# Imprimante thermique ESC/POS (58/80 mm) & tiroir-caisse RJ11

Stockman prend en charge les imprimantes thermiques de tickets **ESC/POS** en **58 mm (32 colonnes)** et **80 mm (48 colonnes)** (Epson, Bixolon, Xprinter, Rongta, Munbyn, Goojprt…) ainsi que l'ouverture du **tiroir-caisse RJ11**.

## 1. Sur le Web (`Réglages → Caisse & Matériel`)
Quatre modes de connexion sont disponibles :
- **Système 58/80 mm** : impression nette adaptée au rouleau via le pilote Windows, macOS ou Linux (sans marge A4).
- **USB direct (WebUSB)** : impression ESC/POS directe sans pilote tiers depuis Google Chrome ou Microsoft Edge (HTTPS).
- **Port Série / COM (WebSerial)** : compatible avec les imprimantes USB-série virtuelles et lecteurs industriels.
- **Pont réseau local (HTTP)** : envoi binaire ESC/POS en `POST` vers votre passerelle réseau locale.

## 2. Sur Mobile (`Réglages → Boutique → Caisse, matériel & NFC`)
- **Système 58/80 mm** : impression thermique immédiate via Android Print Service ou AirPrint.
- **Wi-Fi / LAN (port 9100)** : envoi direct TCP/ESC/POS via le module natif `StockmanEscPos` sur l'adresse IP locale de votre imprimante.
- **Bluetooth / Bluetooth LE** : Bluetooth Classic SPP sur Android (après appairage dans les réglages du téléphone) et Bluetooth LE sur iPhone / iPad.

> Note : l'impression directe Bluetooth et Wi-Fi LAN port 9100 s'active dès l'installation du build natif intégrant `StockmanEscPos`. Sur les anciens binaires mis à jour par OTA, le mode système 58/80 mm assure automatiquement le relais sans erreur.

## 3. Encodage des caractères et QR code
- **CP1252 (€)** : recommandé pour la majorité des imprimantes européennes (accents français et symbole `€`).
- **CP858** : alternative standard pour les imprimantes Epson / compatibles.
- **ASCII** : repli sans accent pour les imprimantes économiques ne gérant pas les tables étendues.
- **QR code natif** : imprime le QR code du reçu numérique directement sur le ticket thermique (sauf en mode formation).

## 4. Tiroir-caisse RJ11 et traçabilité fiscale (JET)
- Le tiroir-caisse se branche sur la prise **RJ11** au dos de l'imprimante thermique (`Pin 2` standard ou `Pin 5`).
- Options configurables : activation du tiroir, ouverture automatique lors d'une vente incluant des **espèces**, et bouton manuel **Tiroir** en caisse.
- Chaque ouverture (vente, test technique ou ouverture manuelle) est enregistrée de façon inaltérable dans le **Journal des Événements Techniques (`CASH_DRAWER_OPENED`)**.
