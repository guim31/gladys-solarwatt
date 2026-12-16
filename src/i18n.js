// -----------------------------------------------------------------------------
// Every text the code shows to the user, in the four languages of the Gladys
// interface (en, fr, de, es). German says "du", Spanish says "usted".
// test/i18n.test.js checks that each one exists in all four, is not empty
// and fits where it is shown, and that no other source file writes a text.
//
// Vocabulary taken from the Gladys interface (front/src/config/i18n): Netzbezug
// / Einspeisung, Eigenverbrauch, Ladestand; importación / exportación de la red,
// autoconsumo, nivel de batería. Brand and product names are not translated.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The text of one language, English when it is missing. */
export function pick(text, language) {
  return text[language] ?? text.en;
}

/** A multi-language object built by one function per language. */
export function localize(build) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, build(language)]));
}

/** Decimal number in the conventions of a language, without thousands separator. */
export function formatNumber(value, digits, language) {
  const text = Number(value).toFixed(digits);
  return language === 'en' ? text : text.replace('.', ',');
}

// --- Device and feature names (frozen by Gladys when the device is created) ---

export const DEVICE_NAMES = {
  installation: {
    en: 'Solarwatt installation',
    fr: 'Installation Solarwatt',
    de: 'Solarwatt-Anlage',
    es: 'Instalación Solarwatt',
  },
  battery: (index) => ({
    en: `Solarwatt battery ${index}`,
    fr: `Batterie Solarwatt ${index}`,
    de: `Solarwatt-Batterie ${index}`,
    es: `Batería Solarwatt ${index}`,
  }),
};

export const FEATURE_NAMES = {
  pvPower: {
    en: 'Solar production',
    fr: 'Production solaire',
    de: 'Solarproduktion',
    es: 'Producción solar',
  },
  housePower: {
    en: 'House consumption',
    fr: 'Consommation de la maison',
    de: 'Hausverbrauch',
    es: 'Consumo de la casa',
  },
  gridImport: {
    en: 'Grid import',
    fr: 'Soutirage du réseau',
    de: 'Netzbezug',
    es: 'Importación de la red',
  },
  gridExport: {
    en: 'Grid export',
    fr: 'Injection dans le réseau',
    de: 'Netzeinspeisung',
    es: 'Exportación a la red',
  },
  productionToday: {
    en: 'Production today',
    fr: 'Production du jour',
    de: 'Produktion heute',
    es: 'Producción de hoy',
  },
  productionTotal: {
    en: 'Total production',
    fr: 'Production totale',
    de: 'Gesamtproduktion',
    es: 'Producción total',
  },
  gridImportTotal: {
    en: 'Energy imported (total)',
    fr: 'Énergie soutirée (total)',
    de: 'Netzbezug (gesamt)',
    es: 'Energía importada (total)',
  },
  gridExportTotal: {
    en: 'Energy exported (total)',
    fr: 'Énergie injectée (total)',
    de: 'Einspeisung (gesamt)',
    es: 'Energía exportada (total)',
  },
  consumptionTotal: {
    en: 'House consumption (total)',
    fr: 'Consommation de la maison (total)',
    de: 'Hausverbrauch (gesamt)',
    es: 'Consumo de la casa (total)',
  },
  batteryLevel: {
    en: 'Charge level',
    fr: 'Niveau de charge',
    de: 'Ladestand',
    es: 'Nivel de carga',
  },
  batteryCharge: {
    en: 'Battery charging',
    fr: 'Charge de la batterie',
    de: 'Batterieladung',
    es: 'Carga de la batería',
  },
  batteryDischarge: {
    en: 'Battery discharging',
    fr: 'Décharge de la batterie',
    de: 'Batterieentladung',
    es: 'Descarga de la batería',
  },
  batteryTemperature: {
    en: 'Battery temperature',
    fr: 'Température de la batterie',
    de: 'Batterietemperatur',
    es: 'Temperatura de la batería',
  },
};

// --- Dashboard widget ---------------------------------------------------------

// Tile labels and status labels: 24 characters at most (SDK bound).
export const WIDGET_TEXT = {
  solar: { en: 'Solar', fr: 'Solaire', de: 'Solar', es: 'Solar' },
  house: { en: 'House', fr: 'Maison', de: 'Haus', es: 'Casa' },
  fromGrid: { en: 'From the grid', fr: 'Soutirage', de: 'Netzbezug', es: 'De la red' },
  toGrid: { en: 'To the grid', fr: 'Injection', de: 'Einspeisung', es: 'A la red' },
  battery: { en: 'Battery', fr: 'Batterie', de: 'Batterie', es: 'Batería' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  selfConsumption: {
    en: 'Self-consumption',
    fr: 'Autoconsommation',
    de: 'Eigenverbrauch',
    es: 'Autoconsumo',
  },
  autonomy: { en: 'Self-sufficiency', fr: 'Autonomie', de: 'Autarkie', es: 'Autosuficiencia' },
  total: { en: 'Total production', fr: 'Production totale', de: 'Gesamt', es: 'Total' },
  charging: { en: 'Charging', fr: 'En charge', de: 'Lädt', es: 'Cargando' },
  discharging: { en: 'Discharging', fr: 'En décharge', de: 'Entlädt', es: 'Descargando' },
  batteryIdle: { en: 'Idle', fr: 'Au repos', de: 'Inaktiv', es: 'En reposo' },
  updated: { en: 'Updated at', fr: 'Actualisé à', de: 'Aktualisiert um', es: 'Actualizado a las' },
  chartTitle: {
    en: 'Production and consumption',
    fr: 'Production et consommation',
    de: 'Produktion und Verbrauch',
    es: 'Producción y consumo',
  },
};

// Sentences of the widget when there is nothing to show (body text, 300 max).
export const WIDGET_MESSAGES = {
  notConfigured: {
    en: 'Enter the IP address of your Solarwatt Manager in the configuration of the integration.',
    fr: "Saisissez l'adresse IP de votre Solarwatt Manager dans la configuration de l'intégration.",
    de: 'Gib die IP-Adresse deines Solarwatt Managers in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección IP de su Solarwatt Manager en la configuración de la integración.',
  },
  noData: {
    en: 'No reading from the Solarwatt Manager yet: check the connection status in the configuration of the integration.',
    fr: "Aucune mesure du Solarwatt Manager pour l'instant : vérifiez l'état de la connexion dans la configuration de l'intégration.",
    de: 'Noch keine Messwerte des Solarwatt Managers: Prüfe den Verbindungsstatus in der Konfiguration der Integration.',
    es: 'Todavía no hay mediciones del Solarwatt Manager: compruebe el estado de la conexión en la configuración de la integración.',
  },
};

// --- Connection status and action messages --------------------------------------

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the IP address of your Solarwatt Manager.',
    fr: "Saisissez l'adresse IP de votre Solarwatt Manager.",
    de: 'Gib die IP-Adresse deines Solarwatt Managers ein.',
    es: 'Introduzca la dirección IP de su Solarwatt Manager.',
  },
  invalidHost: {
    en: 'This address is not valid: enter an IP address or a host name, for example 192.0.2.10.',
    fr: "Cette adresse n'est pas valide : saisissez une adresse IP ou un nom d'hôte, par exemple 192.0.2.10.",
    de: 'Diese Adresse ist ungültig: Gib eine IP-Adresse oder einen Hostnamen ein, zum Beispiel 192.0.2.10.',
    es: 'Esta dirección no es válida: introduzca una dirección IP o un nombre de host, por ejemplo 192.0.2.10.',
  },
  unreachable: (reason) => ({
    en: `The Solarwatt Manager does not answer (${reason}). Check its IP address, and that Gladys is on the same network.`,
    fr: `Le Solarwatt Manager ne répond pas (${reason}). Vérifiez son adresse IP, et que Gladys est sur le même réseau.`,
    de: `Der Solarwatt Manager antwortet nicht (${reason}). Prüfe seine IP-Adresse und ob Gladys im selben Netz ist.`,
    es: `El Solarwatt Manager no responde (${reason}). Compruebe su dirección IP y que Gladys esté en la misma red.`,
  }),
  passwordRequired: {
    en: 'No EnergyManager pro answers at this address. On a Manager flex, enter the password of its local web interface.',
    fr: 'Aucun EnergyManager pro ne répond à cette adresse. Sur un Manager flex, saisissez le mot de passe de son interface web locale.',
    de: 'Unter dieser Adresse antwortet kein EnergyManager pro. Gib bei einem Manager flex das Passwort seiner lokalen Weboberfläche ein.',
    es: 'Ningún EnergyManager pro responde en esta dirección. En un Manager flex, introduzca la contraseña de su interfaz web local.',
  },
  wrongPassword: {
    en: 'The Manager flex refused the password. Enter the one of its local web interface (not the one of the Solarwatt portal). Next try in 5 minutes.',
    fr: 'Le Manager flex a refusé le mot de passe. Saisissez celui de son interface web locale (pas celui du portail Solarwatt). Nouvel essai dans 5 minutes.',
    de: 'Der Manager flex hat das Passwort abgelehnt. Gib das seiner lokalen Weboberfläche ein (nicht das des Solarwatt-Portals). Nächster Versuch in 5 Minuten.',
    es: 'El Manager flex ha rechazado la contraseña. Introduzca la de su interfaz web local (no la del portal Solarwatt). Nuevo intento en 5 minutos.',
  },
  unexpected: (reason) => ({
    en: `The device at this address answers, but not like a Solarwatt Manager (${reason}).`,
    fr: `L'appareil à cette adresse répond, mais pas comme un Solarwatt Manager (${reason}).`,
    de: `Das Gerät unter dieser Adresse antwortet, aber nicht wie ein Solarwatt Manager (${reason}).`,
    es: `El dispositivo en esta dirección responde, pero no como un Solarwatt Manager (${reason}).`,
  }),
  publishFailed: (reason) => ({
    en: `The Solarwatt Manager answers, but Gladys refused its devices (${reason}).`,
    fr: `Le Solarwatt Manager répond, mais Gladys a refusé ses appareils (${reason}).`,
    de: `Der Solarwatt Manager antwortet, aber Gladys hat seine Geräte abgelehnt (${reason}).`,
    es: `El Solarwatt Manager responde, pero Gladys ha rechazado sus dispositivos (${reason}).`,
  }),
  found: ({ flex, batteries }) => {
    const model = flex ? 'Manager flex' : 'EnergyManager pro';
    return {
      en: `Connected to the Solarwatt ${model}. Batteries: ${batteries}. The devices are in the Discovery tab.`,
      fr: `Connecté au ${model} Solarwatt. Batteries : ${batteries}. Les appareils sont dans l'onglet Découverte.`,
      de: `Mit dem Solarwatt ${model} verbunden. Batterien: ${batteries}. Die Geräte findest du im Tab „Entdecken“.`,
      es: `Conectado al ${model} Solarwatt. Baterías: ${batteries}. Los dispositivos están en la pestaña Descubrir.`,
    };
  },
};
