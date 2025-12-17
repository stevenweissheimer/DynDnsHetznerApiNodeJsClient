# Hetzner DynDNS Server

Ein DynDNS-kompatibler HTTP-Server, der die Standard-DynDNS-Update-Schnittstelle implementiert und DNS-Records bei Hetzner aktualisiert.

## Features

- 🌐 **DynDNS-kompatibel** - Funktioniert mit Standard-DynDNS-Clients
- 🔐 **Basic Authentication** - Sichere Authentifizierung über Username/Password
- 🎯 **Automatische Zone-Erkennung** - Zone wird aus dem FQDN ermittelt
- ✨ **Auto-Create** - Erstellt Records automatisch, falls nicht vorhanden
- 📝 **Ausführliches Logging**
- 🚀 **Einfache Konfiguration**

## Voraussetzungen

- Node.js (Version 14 oder höher)
- npm oder yarn
- Hetzner DNS Account mit API-Token
- Mindestens eine DNS-Zone bei Hetzner konfiguriert

## Installation

1. Repository klonen oder Dateien herunterladen

2. Dependencies installieren:
```bash
npm install
```

3. Umgebungsvariablen konfigurieren:
```bash
cp .env.example .env
```

4. `.env`-Datei bearbeiten und Ihre Werte eintragen:
```env
HETZNER_API_TOKEN=ihr_hetzner_cloud_api_token
DYNDNS_USERNAME=admin
DYNDNS_PASSWORD=sicheres_passwort
PORT=8080
```

**Wichtig:** Verwenden Sie den **Hetzner Cloud API Token** (64 Zeichen) von https://console.hetzner.com/, nicht den alten DNS API Token!

## API-Token erstellen

1. Gehen Sie zu https://console.hetzner.com/
2. Wählen Sie Ihr Projekt aus (oder erstellen Sie eines)
3. Navigieren Sie zu **Security → API Tokens**
4. Klicken Sie auf **Generate API Token**
5. Geben Sie einen Namen ein und wählen Sie **Read & Write** Berechtigungen
6. Kopieren Sie den generierten Token (64 Zeichen)

**Hinweis:** Ihre DNS-Zone muss bereits in die neue Hetzner Console migriert sein. Falls sie noch in der alten DNS Console ist, folgen Sie der Anleitung zur Migration.

## Verwendung

### Server starten

```bash
npm start
```

Der Server läuft nun auf dem konfigurierten Port (Standard: 8080).

### Als Hintergrundprozess (mit PM2)
```bash
npm install -g pm2
pm2 start index.js --name hetzner-dyndns
pm2 save
pm2 startup
```

### Mit Docker

**Mit Docker Compose (empfohlen):**
```bash
# Starten
docker-compose up -d

# Logs anzeigen
docker-compose logs -f

# Stoppen
docker-compose down
```

**Manuell mit Docker:**
```bash
# Image bauen
docker build -t hetzner-dyndns .

# Container starten
docker run -d \
  --name hetzner-dyndns \
  --restart unless-stopped \
  -p 8080:8080 \
  -e HETZNER_API_TOKEN=ihr_token \
  -e DYNDNS_USERNAME=admin \
  -e DYNDNS_PASSWORD=password \
  hetzner-dyndns

# Logs anzeigen
docker logs -f hetzner-dyndns
```

## Konfiguration

| Variable | Beschreibung | Standard |
|----------|--------------|----------|
| `HETZNER_API_TOKEN` | API-Token von Hetzner DNS | - (erforderlich) |
| `DYNDNS_USERNAME` | Username für Basic Auth | - (erforderlich) |
| `DYNDNS_PASSWORD` | Password für Basic Auth | - (erforderlich) |
| `PORT` | Server Port | 8080 |

## DynDNS-Client Konfiguration

### Update-URL Format
```
http://<username>:<password>@<server>:<port>/nic/update?hostname=<fqdn>&myip=<ipv4>&myipv6=<ipv6>
```

**Parameter:**
- `hostname` - Vollständiger Domain-Name (FQDN), z.B. `test.sw-business-solutions.de`
- `myip` - IPv4-Adresse (optional, wird automatisch erkannt falls weggelassen)
- `myipv6` - IPv6-Adresse (optional, nur wenn IPv6 unterstützt wird)

### Beispiel: FRITZ!Box
1. **Internet → Freigaben → DynDNS**
2. **DynDNS-Anbieter:** Benutzerdefiniert
3. **Update-URL:** `http://admin:password@<server-ip>:8080/nic/update?hostname=<domain>&myip=<ipaddr>&myipv6=<ip6addr>`
4. **Domainname:** `test.sw-business-solutions.de`
5. **Benutzername:** `admin`
6. **Kennwort:** `password`

**Hinweis:** Ersetzen Sie `<server-ip>` mit der IP-Adresse Ihres Servers (z.B. `192.168.1.100` oder `localhost` falls lokal).

### Beispiel: curl

**Nur IPv4:**
```bash
curl -u admin:password "http://localhost:8080/nic/update?hostname=test.sw-business-solutions.de&myip=203.0.113.42"
```

**IPv4 + IPv6:**
```bash
curl -u admin:password "http://localhost:8080/nic/update?hostname=test.sw-business-solutions.de&myip=203.0.113.42&myipv6=2001:db8::1"
```

**Automatische IP-Erkennung:**
```bash
curl -u admin:password "http://localhost:8080/nic/update?hostname=test.sw-business-solutions.de"
```

### Beispiel: ddclient
```ini
protocol=dyndns2
use=web
server=192.168.1.100
port=8080
login=admin
password=password
home.example.com
```

## Funktionsweise

1. Client sendet Update-Request mit FQDN (z.B. `test.sw-business-solutions.de`)
2. Server prüft Username/Password (Basic Authentication)
3. Server ermittelt automatisch die passende Zone bei Hetzner
4. Server sucht oder erstellt das entsprechende RRSet (A-Record für IPv4, AAAA-Record für IPv6)
5. IP-Adresse(n) werden aktualisiert, falls sich geändert
6. Standard-DynDNS-Response wird zurückgegeben

## API Responses

| Response | Bedeutung |
|----------|-----------|
| `good <ip>` | Erfolgreiche Aktualisierung |
| `nochg <ip>` | IP unverändert (aktuell nicht implementiert) |
| `notfqdn` | Hostname fehlt oder ungültig |
| `nohost` | Hostname/Zone nicht gefunden |
| `badauth` | Authentifizierung fehlgeschlagen |
| `911` | Serverfehler |

## Beispiel-Ausgabe

```
=== Hetzner DynDNS Server ===
✓ Konfiguration geladen
  API-Token: 74k8RZVcMg... (64 Zeichen)
  Username: admin
Server läuft auf Port 8080
Update-URL: http://admin:password@localhost:8080/nic/update?hostname=<fqdn>

[2025-12-17T15:49:00.000Z] Update-Anfrage: test.sw-business-solutions.de → IPv4: 203.0.113.42, IPv6: 2001:db8::1
Zone: sw-business-solutions.de (23865), Record: test
Aktualisiere A RRSet: 203.0.113.10 → 203.0.113.42
✓ IPv4 Record aktualisiert: test.sw-business-solutions.de → 203.0.113.42
Erstelle neues AAAA-RRSet für test...
✓ IPv6 Record aktualisiert: test.sw-business-solutions.de → 2001:db8::1
✓ Erfolgreich: test.sw-business-solutions.de
```

## Fehlerbehandlung

Der Server behandelt folgende Fehler automatisch:
- Ungültige oder fehlende Authentifizierung → `badauth`
- Unbekannte Zone/Hostname → `nohost`
- API-Fehler bei Hetzner → `911`
- Fehlender Hostname-Parameter → `notfqdn`

## Sicherheitshinweise

- Verwenden Sie sichere Passwörter für `DYNDNS_PASSWORD`
- Setzen Sie den Server hinter einem Reverse Proxy mit HTTPS
- Beschränken Sie den Zugriff auf vertrauenswürdige Clients
- Speichern Sie die `.env`-Datei nie in Git (bereits in `.gitignore`)

## Lizenz

MIT

## Support

Bei Fragen oder Problemen:
- Hetzner DNS API Dokumentation: https://dns.hetzner.com/api-docs
- Hetzner Support: https://www.hetzner.com/support
