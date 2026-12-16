# Solarwatt

Verfolge deine **Solarwatt**-Anlage in Gladys: Solarproduktion, Hausverbrauch,
Netzbezug und Einspeisung, Ladestand und Leistung der Batterie — gelesen vom
**Solarwatt Manager in deinem lokalen Netz**, ohne Cloud-Konto.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Diese
> Integration wurde mit echten Antworten von Solarwatt Managern geschrieben und
> getestet, die von Community-Projekten (Home Assistant, ioBroker)
> veröffentlicht wurden, aber noch nicht an einer echten Anlage. Wenn dir etwas
> falsch vorkommt, eröffne ein Issue auf GitHub mit den Logs
> (`LOG_LEVEL=debug`).
>
> Keine Verbindung zur SOLARWATT GmbH. Solarwatt, Manager flex, EnergyManager,
> MyReserve und Battery flex sind Marken ihrer Inhaber.

## Überblick

Die Integration liest den Energiemanager deiner Solarwatt-Anlage über dein
lokales Netz und kennt seine zwei Generationen:

- den **EnergyManager pro** (und den ersten „Manager“ mit seiner Firmware):
  seine lokale Geräteliste, ohne Passwort;
- den **Manager flex** (und rail): seine Energieübersicht, nach einer Anmeldung
  mit dem Passwort seiner lokalen Weboberfläche.

Angelegt werden:

- ein Gerät **Anlage**: Solarproduktion, Hausverbrauch, Netzbezug und
  Einspeisung, und beim EnergyManager pro die Energiezähler;
- ein Gerät pro **Batterie** (MyReserve, Battery flex oder eine andere vom
  Manager gesteuerte Batterie): Ladestand, Lade- und Entladeleistung,
  Temperatur, wenn die Batterie sie liefert.

Dazu kommen ein **Dashboard-Widget** und zwei **Szenen-Auslöser** (Batterie
voll, Batterie leer), und der Netzbezugszähler eines EnergyManager pro speist
die **Energieverfolgung** von Gladys.

## Voraussetzungen

- Gladys **5.3.0** oder neuer.
- Ein Solarwatt **Manager flex**, **Manager rail** oder **EnergyManager pro**
  im **selben Netz** wie Gladys.
- Seine **IP-Adresse**, am besten fest: reserviere sie im DHCP deines Routers.
  Der Name `energymanager.local` funktioniert nur, wenn dein Netz ihn für den
  Gladys-Container auflöst, was selten ist: nimm lieber die Adresse.
- Bei einem **Manager flex**: das Passwort seiner **lokalen Weboberfläche** (die
  Seite unter `http://<Adresse>`). Es ist nicht das Passwort des
  Solarwatt-Portals.

## Konfiguration

Öffne **Integrationen > Solarwatt > Konfiguration**:

| Feld                     | Was du eingibst                                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| IP-Adresse               | Die IP-Adresse (oder der Hostname) des Managers, z. B. `192.0.2.10`. `http://` wird ergänzt; `https://` geht auch. |
| Passwort (Manager flex)  | Das Passwort der lokalen Weboberfläche eines Manager flex. Leer lassen bei einem EnergyManager pro.                |
| Aktualisierungsintervall | Wie oft der Manager gelesen wird: 10, 15 (Standard), 30 oder 60 Sekunden.                                          |
| Sprache                  | Sprache der Namen neuer Geräte und Funktionen (Standard: Französisch).                                             |
| Batterie voll ab (%)     | Ladestand des Auslösers **Batterie voll** (Standard 100).                                                          |
| Batterie leer ab (%)     | Ladestand des Auslösers **Batterie leer** (Standard 10): meist die am Manager eingestellte Reserve.                |

Speichere: Der Verbindungsstatus zeigt, ob der Manager antwortet und welche
Generation er ist. Öffne dann den Tab **Entdecken** und füge die gewünschten
Geräte hinzu. Nur hinzugefügte Geräte werden aktualisiert.

**Takt und Last.** Solarwatt setzt kein Kontingent für seine lokale API, aber
der Manager ist eine kleine Box: Die Integration schickt **eine Anfrage nach
der anderen**, im gewählten Intervall (Home Assistant und ioBroker lesen ihn
alle 10 bis 15 Sekunden). Ein EnergyManager pro liefert jedes Mal seine ganze
Geräteliste (200 bis 400 KB). Bei einem Manager flex meldet sich die
Integration einmal an und behält ihre Sitzung; ein abgelehntes Passwort wird
nur alle 5 Minuten erneut versucht. Solange kein Gerät hinzugefügt ist, wird
nichts gelesen (außer höchstens einmal pro Intervall für das Widget).

## Geräte

Batterienamen kommen vom Manager, wenn er einen liefert, und jedes Gerät lässt
sich in Gladys umbenennen. Die Namen der Funktionen werden einmal vergeben,
beim Anlegen des Geräts, in der Sprache der Konfiguration.

### Anlage

Jeder Fluss ist **positiv**, eine Funktion pro Richtung: Eine Szene muss sich
nie um ein Vorzeichen kümmern.

| Funktion               | Bedeutung                                                               |
| ---------------------- | ----------------------------------------------------------------------- |
| Solarproduktion        | Von den Modulen erzeugte Leistung (W).                                  |
| Hausverbrauch          | Vom Haus verbrauchte Leistung (W).                                      |
| Netzbezug              | Aus dem Netz bezogene Leistung (W).                                     |
| Netzeinspeisung        | Ins Netz eingespeiste Leistung, dein Überschuss (W).                    |
| Produktion heute       | Seit Mitternacht erzeugte Energie (kWh). Nur EnergyManager pro.         |
| Gesamtproduktion       | Produktionszähler seit Inbetriebnahme (kWh). Nur EnergyManager pro.     |
| Netzbezug (gesamt)     | Zähler der aus dem Netz bezogenen Energie (kWh). Nur EnergyManager pro. |
| Einspeisung (gesamt)   | Zähler der eingespeisten Energie (kWh). Nur EnergyManager pro.          |
| Hausverbrauch (gesamt) | Zähler des Hausverbrauchs (kWh). Nur EnergyManager pro.                 |

Eine Funktion gibt es nur, wenn der Manager sie misst. Die lokale API des
Manager flex liefert Leistungen, keine Energiezähler: Beim Manager flex hat die
Anlage nur die vier Leistungsfunktionen.

Der EnergyManager pro liefert einen Produktionszähler seit Inbetriebnahme: Die
Integration zählt daraus die Produktion des Tages, ausgehend von einem Wert,
der gelesen wurde, während die Module nichts erzeugen (vor Sonnenaufgang oder
am Vorabend). **Am Tag, an dem die Integration tagsüber installiert wird,
bleibt „Produktion heute“ bis zum nächsten Morgen leer**: Eine Teilzählung wäre
falsch. Die Zählung übersteht Neustarts (in `/data` gespeichert).

### Batterien

Ein Gerät pro Batterie: **Ladestand** (%), **Batterieladung** und
**Batterieentladung** (W, AC-Seite) und **Batterietemperatur** (°C), wenn die
Batterie sie liefert (eine MyReserve tut es). Hinter einem EnergyManager pro
ist jeder Batteriewandler ein eigenes Gerät, MyReserve oder nicht (Varta…).
Beim Manager flex erscheint die Batterie, sobald der Manager einen Ladestand
meldet.

## Energieverfolgung

Beim EnergyManager pro wird der Zähler **Netzbezug (gesamt)** als
Energie-**Index** veröffentlicht: Wenn du das Gerät Anlage hinzufügst, legt
Gladys seine Funktionen „Verbrauch“ und „Kosten“ an und berechnet jede halbe
Stunde die aus dem Netz bezogene Energie, mit den Kosten deines Vertrags. Das
ist, was dein Versorger abrechnet: Selbst verbrauchter Solarstrom ist gratis
und nicht enthalten.

Die anderen Zähler zählen nie als Verbrauch: **Einspeisung** ist ein
Einspeiseindex, **Gesamtproduktion** ein Produktionsindex, **Hausverbrauch
(gesamt)** ein Hausindex. Ein Manager flex liefert lokal keinen Zähler: keine
Energieverfolgung mit ihm.

## Widget

Bearbeite ein Dashboard und füge das Widget **Solarwatt** hinzu. Es zeigt in
einer Karte:

- die Kacheln **Solar**, **Haus**, **Netzbezug**, **Einspeisung**,
  **Batterie** (Ladestand; der Mittelwert mehrerer Batterien) und **Heute**
  (EnergyManager pro), live;
- ein Diagramm von Produktion und Verbrauch der letzten 24 Stunden;
- eine Liste: Eigenverbrauch und Autarkie im Moment (%), Batteriezustand
  (lädt, entlädt, inaktiv, mit der Leistung), Gesamtproduktion, Uhrzeit des
  letzten Messwerts.

Das Widget lässt den Manager nie mehr arbeiten: Es zeigt den letzten Messwert.
Kacheln, die die Anlage nicht messen kann, entfallen.

Die Einstellung **Angezeigte Blöcke** blendet das Diagramm oder die Statusliste aus; die Kacheln bleiben immer.

## Szenen-Auslöser

Unter **Integrationen** im Szenen-Editor:

- **Solarwatt-Batterie voll**: Der Ladestand hat die Schwelle „voll“ der
  Konfiguration erreicht. Löst erst nach einem Rückgang um 5 Punkte erneut
  aus.
- **Solarwatt-Batterie leer**: Der Ladestand ist auf die Schwelle „leer“
  gefallen. Löst erst nach einem Anstieg um 5 Punkte erneut aus.

Wähle eine Batterie oder lass das Feld für eine beliebige leer. Variablen
beider: `{{triggerEvent.data.battery}}` (Name) und
`{{triggerEvent.data.level}}`. Beim ersten Messwert nach einem Start löst nichts
aus: Nur Änderungen zählen.

Ein **Solarüberschuss** braucht keinen eigenen Auslöser: Nimm den Auslöser
**Gerätestatusänderung** auf der Funktion **Netzeinspeisung** der Anlage, mit
der Schwelle („über 1500 W“) und, wenn du willst, einer Dauer.

## Aktion

**Verbindung testen** (Tab Konfiguration) liest den Manager und zeigt, was
gefunden wurde: EnergyManager pro oder Manager flex und die Anzahl der
Batterien. Die gefundenen Geräte erscheinen im Tab Entdecken. Ein Fehler wird
rot angezeigt, mit seinem Grund.

## Szenenbeispiele

- **Überschuss nutzen**: _Gerätestatusänderung_ — „Netzeinspeisung“ der Anlage
  über 1500 W für 10 Minuten → Steckdose des Warmwasserboilers einschalten.
  Eine zweite Szene schaltet sie aus, wenn „Netzbezug“ über 500 W steigt.
- **Batterie mittags voll**: _Solarwatt-Batterie voll_ → Steckdose der
  Spülmaschine oder die Ladestation des Autos starten.
- **Batterie abends leer**: _Solarwatt-Batterie leer_ → eine Nachricht senden
  oder die Heiztemperatur um ein Grad senken.

## Fehlerbehebung

- **„Der Solarwatt Manager antwortet nicht“**: Prüfe die IP-Adresse (sie kann
  sich geändert haben: reserviere sie in deinem Router) und ob Gladys und der
  Manager im selben Netz sind.
- **„Unter dieser Adresse antwortet kein EnergyManager pro“**: Es ist ein
  Manager flex (oder ein anderes Gerät): Gib das Passwort seiner lokalen
  Weboberfläche ein.
- **„Der Manager flex hat das Passwort abgelehnt“**: Gib das Passwort seiner
  lokalen Weboberfläche ein, nicht das des Solarwatt-Portals. Der nächste
  Versuch folgt 5 Minuten später, oder sofort beim Speichern der Konfiguration.
- **Kein Gerät im Tab Entdecken**: Drücke **Verbindung testen**; die Meldung
  sagt, was der Manager geantwortet hat.
- **Die Werte ändern sich nicht**: Nur hinzugefügte Geräte werden
  aktualisiert. Sieh dir die Logs der Integration an und setze
  `LOG_LEVEL=debug`, um jeden Lesevorgang zu sehen.
- **„Produktion heute“ ist leer**: normal am Tag der Installation (siehe Anlage
  oben); sie beginnt am nächsten Morgen.

## Grenzen

- Ohne die Hardware entwickelt (siehe oben auf dieser Seite): Rückmeldungen aus
  der Praxis sind willkommen, besonders von einem Manager flex.
- Nur lesend: Nichts wird gesteuert (kein Batteriemodus, keine Reserve, keine
  smarte Steckdose).
- Ein Manager pro Integration (eine IP-Adresse).
- Manager flex: nur Leistungen und Ladestand, so wie seine lokale API sie
  liefert (keine Energiezähler, keine Batterietemperatur). Die Portaldaten
  (Statistiken, andere Geräte) werden nicht gelesen: Dafür bräuchte es die Cloud.
- Ein Manager flex, dessen Firmware keine öffentlichen Gateway-Infos hat, wird
  einmalig nach seiner Adresse benannt: Seine Geräte behalten diesen Namen,
  auch wenn sich die Adresse später ändert.
- Keine automatische Erkennung: Die Adresse wird von Hand eingegeben.
- Eigenverbrauch und Autarkie erscheinen nur im Widget: Gladys hat keinen
  Funktionstyp für ein Energieverhältnis.
- Die Auslöser reagieren nur auf Änderungen, nie auf den ersten Messwert nach
  einem Start.

## Daten und Netzwerk

- Die Integration spricht nur mit der eingegebenen Adresse, in deinem lokalen
  Netz, über HTTP (oder HTTPS, wenn der Manager dorthin umleitet, mit seinem
  selbstsignierten Zertifikat). Keine Cloud, keine Daten nach außen.
- Das Passwort eines Manager flex bleibt in der von Gladys gespeicherten
  Konfiguration; es geht nur an den Manager und wird nie in die Logs oder nach
  `/data` geschrieben.
- Die Integration speichert zwei kleine Dateien in ihrem Volume `/data`: die Geräteliste
  deiner Anlage (Kiwigrid-Kennungen oder Seriennummer, damit die Geräte nach
  einem Neustart bleiben, auch wenn der Manager aus ist) und den Bezugswert der
  Tagesproduktion.
