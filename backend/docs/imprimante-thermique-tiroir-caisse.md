# Imprimante thermique ESC/POS (58/80 mm) & tiroir-caisse RJ11

Stockman prend en charge les imprimantes thermiques de tickets **ESC/POS** en **58 mm (32 colonnes)** et **80 mm (48 colonnes)** (Epson, Bixolon, Xprinter, Rongta, Munbyn, Goojprt…) ainsi que l'ouverture du **tiroir-caisse RJ11**.

## 1. Sur le Web (`Réglages → Boutique → Matériel de caisse`)
Quatre modes de connexion sont disponibles :
- **Imprimante du PC (Standard 58/80 mm)** : impression nette adaptée au rouleau via le pilote Windows, macOS ou Linux (sans marge A4).
- **Câble USB direct (WebUSB)** : impression ESC/POS directe sans pilote tiers depuis Google Chrome ou Microsoft Edge (HTTPS).
- **Port série / COM (WebSerial)** : compatible avec les imprimantes USB-série virtuelles et lecteurs industriels.
- **Réseau local (passerelle HTTP)** : envoi binaire ESC/POS en `POST` vers votre passerelle réseau locale.

## 2. Sur Mobile (`Réglages → Boutique → Matériel de caisse`)
- **Standard (58/80 mm)** : impression thermique immédiate via Android Print Service ou AirPrint.
- **Bluetooth / Bluetooth LE** : Bluetooth Classic SPP sur Android (après association dans les réglages du téléphone) et Bluetooth LE sur iPhone / iPad.
- **Wi-Fi / Réseau (port 9100 par défaut)** : envoi direct TCP/ESC/POS via le module natif `StockmanEscPos` sur l'adresse IP locale de votre imprimante.

> Note : l'impression directe Bluetooth et Wi-Fi / Réseau s'active dès l'installation du build natif intégrant `StockmanEscPos`. Sur les anciens binaires mis à jour par OTA, le mode Standard assure automatiquement le relais sans erreur.

## 3. Options avancées (encodage, port réseau, coupe papier, QR code)
Pour garder l'écran simple au quotidien, les réglages techniques sont rangés dans le volet repliable **Options avancées** :
- **CP1252 (€)** : recommandé pour la majorité des imprimantes européennes (accents français et symbole `€`).
- **CP858** : alternative standard pour les imprimantes Epson / compatibles.
- **ASCII** : repli sans accent pour les imprimantes économiques ne gérant pas les tables étendues.
- **Port réseau** : `9100` par défaut sur mobile (Wi-Fi / Réseau).
- **Coupe papier automatique** et **QR code du reçu numérique** (désactivé en mode formation).

## 4. Tiroir-caisse RJ11 et traçabilité fiscale (JET)
- Le tiroir-caisse se branche sur la prise **RJ11** au dos de l'imprimante thermique (`Broche 2` standard ou `Broche 5`, réglables dans **Options avancées**).
- Options configurables : activation du tiroir (« Tiroir-caisse connecté à l'imprimante »), ouverture automatique lors d'un paiement en **espèces**, et bouton manuel **Tiroir** en caisse.
- Chaque ouverture (vente, test technique ou ouverture manuelle) est enregistrée de façon inaltérable dans le **Journal des Événements Techniques (`CASH_DRAWER_OPENED`)**.
