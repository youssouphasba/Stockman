Pod::Spec.new do |s|
  s.name           = 'StockmanEscPos'
  s.version        = '1.0.0'
  s.summary        = 'Impression thermique ESC/POS (TCP/LAN & BLE) et tiroir-caisse RJ11 pour Stockman.'
  s.description    = 'Module natif Expo local pour imprimer sur les imprimantes thermiques 58/80 mm en réseau TCP 9100 et Bluetooth LE.'
  s.license        = 'MIT'
  s.author         = 'Stockman'
  s.homepage       = 'https://stockman.pro'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }
end
