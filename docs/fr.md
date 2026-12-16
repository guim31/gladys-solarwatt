# Solarwatt

Suivez votre installation **Solarwatt** dans Gladys : production solaire,
consommation de la maison, soutirage et injection sur le réseau, niveau et flux
de la batterie — lus sur le **Solarwatt Manager de votre réseau local**, sans
compte cloud.

> **Développée sans le matériel : vos retours sont les bienvenus.** Cette
> intégration a été écrite et testée sur des réponses réelles de Solarwatt
> Manager publiées par des projets communautaires (Home Assistant, ioBroker),
> pas encore sur une vraie installation. Si quelque chose vous semble faux,
> ouvrez une issue sur GitHub avec les journaux (`LOG_LEVEL=debug`).
>
> Sans lien avec SOLARWATT GmbH. Solarwatt, Manager flex, EnergyManager,
> MyReserve et Battery flex sont des marques de leurs propriétaires.

## Présentation

L'intégration lit le gestionnaire d'énergie de votre installation Solarwatt,
sur votre réseau local. Elle connaît ses deux générations :

- l'**EnergyManager pro** (et le premier « Manager » sur son firmware) : sa
  liste d'appareils locale, sans mot de passe ;
- le **Manager flex** (et rail) : sa vue d'ensemble énergétique, après une
  connexion avec le mot de passe de son interface web locale.

Elle crée :

- un appareil **installation** : production solaire, consommation de la
  maison, soutirage et injection, et sur un EnergyManager pro les compteurs
  d'énergie ;
- un appareil par **batterie** (MyReserve, Battery flex, ou une autre batterie
  pilotée par le Manager) : niveau de charge, puissance de charge et de
  décharge, température quand la batterie la donne.

Elle ajoute aussi un **widget** de tableau de bord et deux **déclencheurs de
scène** (batterie pleine, batterie vide), et alimente le **suivi d'énergie** de
Gladys avec le compteur de soutirage d'un EnergyManager pro.

## Prérequis

- Gladys **5.3.0** ou plus récent.
- Un **Manager flex**, **Manager rail** ou **EnergyManager pro** Solarwatt,
  branché sur le **même réseau** que Gladys.
- Son **adresse IP**, fixe de préférence : réservez-la dans le DHCP de votre
  box. Le nom `energymanager.local` ne marche que si votre réseau le résout
  pour le conteneur de Gladys, ce qui est rare : préférez l'adresse.
- Sur un **Manager flex** : le mot de passe de son **interface web locale** (la
  page que vous ouvrez sur `http://<adresse>`). Ce n'est pas le mot de passe du
  portail Solarwatt.

## Configuration

Ouvrez **Intégrations > Solarwatt > Configuration** :

| Champ                          | Que saisir                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Adresse IP                     | L'adresse IP (ou le nom d'hôte) du Manager, par ex. `192.0.2.10`. `http://` est ajouté ; `https://` marche aussi. |
| Mot de passe (Manager flex)    | Le mot de passe de l'interface web locale d'un Manager flex. Laisser vide pour un EnergyManager pro.              |
| Intervalle de rafraîchissement | Fréquence de lecture du Manager : 10, 15 (par défaut), 30 ou 60 secondes.                                         |
| Langue                         | Langue des noms des nouveaux appareils et fonctionnalités (français par défaut).                                  |
| Batterie pleine à (%)          | Niveau de charge du déclencheur **Batterie pleine** (100 par défaut).                                             |
| Batterie vide à (%)            | Niveau de charge du déclencheur **Batterie vide** (10 par défaut) : en général la réserve réglée sur le Manager.  |

Enregistrez : l'état de la connexion indique si le Manager répond, et quelle
génération il est. Ouvrez ensuite l'onglet **Découverte** et ajoutez les
appareils voulus. Seuls les appareils ajoutés sont rafraîchis.

**Rythme et charge.** Solarwatt ne fixe aucun quota sur son API locale, mais le
Manager est un petit boîtier : l'intégration envoie **une requête à la fois**,
à l'intervalle choisi (Home Assistant et ioBroker le lisent toutes les 10 à
15 secondes). Un EnergyManager pro renvoie à chaque fois toute sa liste
d'appareils (200 à 400 Ko). Sur un Manager flex, l'intégration se connecte une
fois et garde sa session ; un mot de passe refusé n'est réessayé que toutes
les 5 minutes. Rien n'est lu tant qu'aucun appareil n'est ajouté (sauf, une
fois par intervalle au plus, pour le widget).

## Appareils

Les noms des batteries viennent du Manager quand il en donne un, et tout
appareil se renomme dans Gladys. Les noms des fonctionnalités sont donnés une
fois, à la création de l'appareil, dans la langue de la configuration.

### Installation

Chaque flux est **positif**, une fonctionnalité par sens : une scène n'a jamais
à se soucier d'un signe.

| Fonctionnalité                    | Signification                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| Production solaire                | Puissance produite par les panneaux (W).                                             |
| Consommation de la maison         | Puissance consommée par la maison (W).                                               |
| Soutirage du réseau               | Puissance prise au réseau (W).                                                       |
| Injection dans le réseau          | Puissance envoyée sur le réseau, votre surplus (W).                                  |
| Production du jour                | Énergie produite depuis minuit (kWh). EnergyManager pro seulement.                   |
| Production totale                 | Compteur de production depuis la mise en service (kWh). EnergyManager pro seulement. |
| Énergie soutirée (total)          | Compteur de l'énergie prise au réseau (kWh). EnergyManager pro seulement.            |
| Énergie injectée (total)          | Compteur de l'énergie envoyée sur le réseau (kWh). EnergyManager pro seulement.      |
| Consommation de la maison (total) | Compteur de la consommation de la maison (kWh). EnergyManager pro seulement.         |

Une fonctionnalité n'existe que si le Manager la mesure. L'API locale du
Manager flex donne des puissances, pas de compteurs d'énergie : sur un Manager
flex, l'installation n'a que les quatre fonctionnalités de puissance.

L'EnergyManager pro donne un compteur de production depuis la mise en
service : l'intégration en déduit la production du jour, à partir d'une mesure
prise quand les panneaux ne produisent rien (avant le lever du soleil, ou la
veille au soir). **Le jour où l'intégration est installée en pleine journée,
« Production du jour » reste vide jusqu'au lendemain matin** : un compte
partiel serait faux. Le compte survit aux redémarrages (gardé dans `/data`).

### Batteries

Un appareil par batterie : **Niveau de charge** (%), **Charge de la batterie**
et **Décharge de la batterie** (W, côté AC), et **Température de la batterie**
(°C) quand la batterie la donne (une MyReserve, oui). Derrière un
EnergyManager pro, chaque convertisseur de batterie est son propre appareil,
MyReserve ou non (Varta…). Sur un Manager flex, la batterie apparaît dès que le
Manager donne un niveau de charge.

## Suivi d'énergie

Sur un EnergyManager pro, le compteur **Énergie soutirée (total)** est publié
comme **index** d'énergie : quand vous ajoutez l'appareil installation, Gladys
crée ses fonctionnalités « consommation » et « coût » et calcule l'énergie
prise au réseau chaque demi-heure, avec le coût de votre contrat. C'est ce que
votre fournisseur facture : l'énergie solaire que vous consommez vous-même est
gratuite et n'y est pas.

Les autres compteurs ne comptent jamais comme consommation : **Énergie
injectée** est un index d'injection, **Production totale** un index de
production, **Consommation de la maison (total)** un index de la maison. Un
Manager flex ne donne aucun compteur en local : pas de suivi d'énergie avec
lui.

## Widget

Modifiez un tableau de bord et ajoutez le widget **Solarwatt**. Il montre, dans
une seule carte :

- les tuiles **Solaire**, **Maison**, **Soutirage**, **Injection**,
  **Batterie** (niveau de charge ; la moyenne de plusieurs batteries) et
  **Aujourd'hui** (EnergyManager pro), en direct ;
- un graphique de la production et de la consommation des dernières 24 heures ;
- une liste : autoconsommation et autonomie à l'instant (%), état de la
  batterie (en charge, en décharge, au repos, avec la puissance), production
  totale, heure de la dernière mesure.

Le widget ne fait jamais travailler le Manager davantage : il montre la
dernière mesure. Les tuiles que l'installation ne peut pas mesurer sont
omises.

Son réglage **Blocs à afficher** masque le graphique ou la liste d'état ; les tuiles restent toujours.

## Déclencheurs de scène

Dans la rubrique **Intégrations** de l'éditeur de scènes :

- **Batterie Solarwatt pleine** : le niveau de charge a atteint le seuil
  « pleine » de la configuration. Ne se redéclenche qu'après une baisse de
  5 points.
- **Batterie Solarwatt vide** : le niveau de charge est descendu au seuil
  « vide ». Ne se redéclenche qu'après une hausse de 5 points.

Choisissez une batterie ou laissez vide pour n'importe laquelle. Variables des
deux : `{{triggerEvent.data.battery}}` (nom) et `{{triggerEvent.data.level}}`.
Aucun déclencheur ne part à la première mesure après un démarrage : seuls les
changements comptent.

Un **surplus solaire** n'a pas besoin de déclencheur à lui : utilisez le
déclencheur **Changement d'état d'un appareil** sur la fonctionnalité
**Injection dans le réseau** de l'installation, avec le seuil (« au-dessus de
1500 W ») et, si vous voulez, une durée.

## Action

**Tester la connexion** (onglet Configuration) lit le Manager et indique ce
qu'il a trouvé : EnergyManager pro ou Manager flex, et le nombre de batteries.
Les appareils trouvés sont publiés dans l'onglet Découverte. Un échec
s'affiche en rouge, avec sa raison.

## Exemples de scènes

- **Profiter du surplus** : _Changement d'état d'un appareil_ — « Injection
  dans le réseau » de l'installation au-dessus de 1500 W pendant 10 minutes →
  allumer la prise du chauffe-eau. Une seconde scène l'éteint quand
  « Soutirage du réseau » dépasse 500 W.
- **Batterie pleine à midi** : _Batterie Solarwatt pleine_ → lancer la prise du
  lave-vaisselle, ou la borne de recharge de la voiture.
- **Batterie vide le soir** : _Batterie Solarwatt vide_ → envoyer un message, ou
  baisser la consigne de chauffage d'un degré.

## Dépannage

- **« Le Solarwatt Manager ne répond pas »** : vérifiez l'adresse IP (elle a
  pu changer : réservez-la dans votre box), et que Gladys et le Manager sont
  sur le même réseau.
- **« Aucun EnergyManager pro ne répond à cette adresse »** : c'est un Manager
  flex (ou un autre appareil) : saisissez le mot de passe de son interface web
  locale.
- **« Le Manager flex a refusé le mot de passe »** : saisissez celui de son
  interface web locale, pas celui du portail Solarwatt. Nouvel essai 5 minutes
  plus tard, ou tout de suite en enregistrant la configuration.
- **Aucun appareil dans l'onglet Découverte** : appuyez sur **Tester la
  connexion** ; son message dit ce que le Manager a répondu.
- **Les valeurs ne bougent pas** : seuls les appareils ajoutés à Gladys sont
  rafraîchis. Regardez les journaux de l'intégration, et réglez
  `LOG_LEVEL=debug` pour voir chaque lecture.
- **« Production du jour » est vide** : normal le jour de l'installation (voir
  Installation plus haut) ; elle démarre le lendemain matin.

## Limites

- Développée sans le matériel (voir en haut de cette page) : les retours
  d'utilisation sont bienvenus, surtout d'un Manager flex.
- Lecture seule : rien n'est piloté (ni mode de batterie, ni réserve, ni prise
  connectée).
- Un Manager par intégration (une adresse IP).
- Manager flex : puissances et niveau de charge seulement, comme les donne son
  API locale (ni compteurs d'énergie, ni température de batterie). Les données
  du portail (statistiques, autres appareils) ne sont pas lues : elles
  demandent le cloud.
- Un Manager flex dont le firmware n'a pas d'informations publiques de
  passerelle est nommé d'après son adresse, une fois pour toutes : ses
  appareils gardent ce nom si l'adresse change ensuite.
- Pas de découverte automatique : l'adresse se saisit à la main.
- L'autoconsommation et l'autonomie ne s'affichent que dans le widget : Gladys
  n'a pas de type de fonctionnalité pour un ratio d'énergie.
- Les déclencheurs partent sur des changements seulement, jamais à la première
  mesure après un démarrage.

## Données et réseau

- L'intégration ne parle qu'à l'adresse que vous avez saisie, sur votre réseau
  local, en HTTP (ou en HTTPS quand le Manager y redirige, en acceptant son
  certificat auto-signé). Pas de cloud, aucune donnée envoyée à l'extérieur.
- Le mot de passe d'un Manager flex reste dans la configuration gardée par
  Gladys ; il n'est envoyé qu'au Manager, jamais écrit dans les journaux ni
  dans `/data`.
- Elle garde deux petits fichiers dans son volume `/data` : la liste des
  appareils de votre installation (identifiants Kiwigrid ou numéro de série,
  pour que les appareils restent après un redémarrage, même Manager éteint) et
  la référence de la production du jour.
