require('dotenv').config();
const express = require('express');
const axios = require('axios');

const app = express();

// Konfiguration
const HETZNER_API_TOKEN = process.env.HETZNER_API_TOKEN?.trim();
const DYNDNS_USERNAME = process.env.DYNDNS_USERNAME?.trim();
const DYNDNS_PASSWORD = process.env.DYNDNS_PASSWORD?.trim();
const PORT = parseInt(process.env.PORT || '8080');

// Hetzner Cloud API (für migrierte DNS Zones)
const API_BASE_URL = 'https://api.hetzner.cloud/v1';

// Cache für Zone-Informationen
const zoneCache = new Map();

/**
 * Alle Zones von Hetzner abrufen
 */
async function getAllZones() {
  try {
    const response = await axios.get(`${API_BASE_URL}/zones`, {
      headers: {
        'Authorization': `Bearer ${HETZNER_API_TOKEN}`
      }
    });
    return response.data.zones;
  } catch (error) {
    if (error.response?.status === 401) {
      console.error('❌ Authentifizierung fehlgeschlagen!');
      console.error('   Der Hetzner API-Token ist ungültig oder fehlt.');
      console.error('   Token-Länge:', HETZNER_API_TOKEN?.length || 0, 'Zeichen');
      console.error('   Bitte prüfen Sie den Token in der .env-Datei.');
    }
    console.error('Fehler beim Abrufen der Zones:', error.message);
    throw error;
  }
}

/**
 * Zone ID anhand des FQDN ermitteln
 */
async function findZoneForHostname(fqdn) {
  // Cache prüfen
  if (zoneCache.size === 0) {
    const zones = await getAllZones();
    zones.forEach(zone => {
      zoneCache.set(zone.name, zone.id);
    });
  }

  // Longest match: subdomain.example.com -> erst example.com, dann com
  const parts = fqdn.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    const domain = parts.slice(i).join('.');
    if (zoneCache.has(domain)) {
      const hostname = i > 0 ? parts.slice(0, i).join('.') : '@';
      return {
        zoneId: zoneCache.get(domain),
        zoneName: domain,
        hostname: hostname
      };
    }
  }

  throw new Error(`Keine Zone gefunden für: ${fqdn}`);
}

/**
 * DNS-RRSet anhand des Hostnamens finden
 */
async function findRRSetByHostname(zoneId, hostname) {
  try {
    const response = await axios.get(
      `${API_BASE_URL}/zones/${zoneId}/rrsets`,
      {
        headers: {
          'Authorization': `Bearer ${HETZNER_API_TOKEN}`
        }
      }
    );

    const rrset = response.data.rrsets.find(
      r => r.name === hostname && r.type === 'A'
    );

    if (!rrset) {
      throw new Error(`A-RRSet für Hostname "${hostname}" nicht gefunden`);
    }

    return rrset;
  } catch (error) {
    console.error('Fehler beim Suchen des DNS-RRSets:', error.message);
    throw error;
  }
}

/**
 * DNS-RRSet bei Hetzner aktualisieren oder erstellen
 */
async function updateOrCreateDNSRecord(zoneId, hostname, newIP, recordType = 'A') {
  try {
    // Versuche, bestehendes RRSet zu finden
    let rrset;
    try {
      const response = await axios.get(
        `${API_BASE_URL}/zones/${zoneId}/rrsets`,
        {
          headers: {
            'Authorization': `Bearer ${HETZNER_API_TOKEN}`
          }
        }
      );

      rrset = response.data.rrsets.find(
        r => r.name === hostname && r.type === recordType
      );

      if (!rrset) {
        throw new Error(`${recordType}-RRSet für Hostname "${hostname}" nicht gefunden`);
      }
    } catch (error) {
      // RRSet existiert nicht, erstelle neues
      console.log(`Erstelle neues ${recordType}-RRSet für ${hostname}...`);
      const response = await axios.post(
        `${API_BASE_URL}/zones/${zoneId}/rrsets`,
        {
          name: hostname,
          type: recordType,
          ttl: 60,
          records: [
            {
              value: newIP
            }
          ]
        },
        {
          headers: {
            'Authorization': `Bearer ${HETZNER_API_TOKEN}`,
            'Content-Type': 'application/json'
          }
        }
      );
      return response.data.rrset;
    }

    // Prüfe, ob Update nötig ist
    const currentIP = rrset.records[0]?.value;
    if (currentIP === newIP) {
      console.log(`${recordType} IP unverändert: ${newIP}`);
      return rrset;
    }

    // Update bestehendes RRSet
    console.log(`Aktualisiere ${recordType} RRSet: ${currentIP} → ${newIP}`);
    const response = await axios.put(
      `${API_BASE_URL}/zones/${zoneId}/rrsets/${encodeURIComponent(rrset.id)}`,
      {
        records: [
          {
            value: newIP
          }
        ],
        ttl: 60
      },
      {
        headers: {
          'Authorization': `Bearer ${HETZNER_API_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );
    return response.data.rrset;
  } catch (error) {
    console.error(`Fehler beim Aktualisieren des ${recordType}-RRSets:`, error.message);
    throw error;
  }
}

/**
 * Basic Auth Middleware
 */
function basicAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="DynDNS"');
    return res.status(401).send('badauth');
  }

  const credentials = Buffer.from(authHeader.split(' ')[1], 'base64').toString();
  const [username, password] = credentials.split(':');

  if (username !== DYNDNS_USERNAME || password !== DYNDNS_PASSWORD) {
    return res.status(401).send('badauth');
  }

  next();
}

/**
 * DynDNS Update Endpoint (IPv4)
 * URL: /nic/update?hostname=subdomain.example.com&myip=1.2.3.4
 */
app.get('/nic/update', basicAuth, async (req, res) => {
  const hostname = req.query.hostname;
  const myip = req.query.myip || req.ip.replace('::ffff:', '');
  const myipv6 = req.query.myipv6;

  console.log(`[${new Date().toISOString()}] Update-Anfrage: ${hostname} → IPv4: ${myip}${myipv6 ? `, IPv6: ${myipv6}` : ''}`);

  if (!hostname) {
    return res.send('notfqdn');
  }

  try {
    // Zone und Hostname ermitteln
    const { zoneId, zoneName, hostname: recordName } = await findZoneForHostname(hostname);
    console.log(`Zone: ${zoneName} (${zoneId}), Record: ${recordName}`);

    // IPv4 A-Record aktualisieren
    await updateOrCreateDNSRecord(zoneId, recordName, myip, 'A');
    console.log(`✓ IPv4 Record aktualisiert: ${hostname} → ${myip}`);

    // IPv6 AAAA-Record aktualisieren (falls angegeben)
    if (myipv6) {
      await updateOrCreateDNSRecord(zoneId, recordName, myipv6, 'AAAA');
      console.log(`✓ IPv6 Record aktualisiert: ${hostname} → ${myipv6}`);
    }

    console.log(`✓ Erfolgreich: ${hostname}`);
    res.send(`good ${myip}`);
  } catch (error) {
    console.error('Fehler:', error.message);
    
    if (error.message.includes('nicht gefunden')) {
      return res.send('nohost');
    }
    
    res.send('911');
  }
});

/**
 * Healthcheck Endpoint
 */
app.get('/health', (req, res) => {
  res.send('OK');
});

/**
 * Root Endpoint
 */
app.get('/', (req, res) => {
  res.send('Hetzner DynDNS Server läuft');
});

/**
 * Validierung der Umgebungsvariablen
 */
function validateConfig() {
  const required = ['HETZNER_API_TOKEN', 'DYNDNS_USERNAME', 'DYNDNS_PASSWORD'];
  const missing = required.filter(key => !process.env[key]);

  if (missing.length > 0) {
    console.error('❌ Fehlende Umgebungsvariablen:', missing.join(', '));
    console.error('   Bitte erstellen Sie eine .env-Datei mit allen erforderlichen Werten.');
    process.exit(1);
  }
  
  console.log('✓ Konfiguration geladen');
  console.log(`  API-Token: ${HETZNER_API_TOKEN.substring(0, 10)}... (${HETZNER_API_TOKEN.length} Zeichen)`);
  console.log(`  Username: ${DYNDNS_USERNAME}`);
}

// Start
console.log('=== Hetzner DynDNS Server ===');
validateConfig();

app.listen(PORT, () => {
  console.log(`Server läuft auf Port ${PORT}`);
  console.log(`Update-URL: http://${DYNDNS_USERNAME}:${DYNDNS_PASSWORD}@localhost:${PORT}/nic/update?hostname=<fqdn>`);
  console.log('');
});
