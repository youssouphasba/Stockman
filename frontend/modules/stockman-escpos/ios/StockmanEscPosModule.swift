import CoreBluetooth
import ExpoModulesCore
import Foundation
import Network

private let knownThermalServiceUUIDs: Set<String> = ["18F0", "FF00", "FFE0", "AE30", "49535343-FE7D-4AE5-8FA9-9FAFD205E455"]
private let knownThermalCharUUIDs: Set<String> = ["2AF1", "FF02", "FFE1", "AE01", "49535343-8841-43F4-A8D4-ECBE34729BB3"]

private class BlePrinterClient: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  private var central: CBCentralManager!
  private var mode: String = "idle" // scan | send
  private var targetId: UUID?
  private var payload: Data?
  private var discovered: [UUID: [String: Any]] = [:]
  private var activePeripheral: CBPeripheral?
  private var promise: Promise?
  private var timeoutWork: DispatchWorkItem?
  private var finished = false

  func scan(durationMs: Int, promise: Promise) {
    self.mode = "scan"
    self.promise = promise
    self.discovered.removeAll()
    self.finished = false
    self.central = CBCentralManager(delegate: self, queue: .main)
    let work = DispatchWorkItem { [weak self] in
      guard let self = self, !self.finished else { return }
      self.central.stopScan()
      self.resolve(Array(self.discovered.values))
    }
    self.timeoutWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(max(1500, min(durationMs, 8000))), execute: work)
  }

  func send(peripheralId: String, data: Data, promise: Promise) {
    guard let uuid = UUID(uuidString: peripheralId) else {
      promise.reject("ESCPOS_BLE_ID", "Identifiant d'imprimante BLE invalide.", nil)
      return
    }
    self.mode = "send"
    self.targetId = uuid
    self.payload = data
    self.promise = promise
    self.finished = false
    self.central = CBCentralManager(delegate: self, queue: .main)
    let work = DispatchWorkItem { [weak self] in
      guard let self = self, !self.finished else { return }
      if let p = self.activePeripheral {
        self.central.cancelPeripheralConnection(p)
      }
      self.reject(code: "ESCPOS_BLE_TIMEOUT", message: "Délai dépassé lors de l'envoi BLE vers l'imprimante.")
    }
    self.timeoutWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(12), execute: work)
  }

  private func resolve(_ value: Any) {
    guard !finished else { return }
    finished = true
    timeoutWork?.cancel()
    promise?.resolve(value)
    promise = nil
  }

  private func reject(code: String, message: String) {
    guard !finished else { return }
    finished = true
    timeoutWork?.cancel()
    promise?.reject(code, message, nil)
    promise = nil
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    switch central.state {
    case .poweredOn:
      if mode == "scan" {
        central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
      } else if mode == "send", let targetId = targetId {
        let known = central.retrievePeripherals(withIdentifiers: [targetId])
        if let p = known.first {
          activePeripheral = p
          p.delegate = self
          central.connect(p, options: nil)
        } else {
          central.scanForPeripherals(withServices: nil, options: nil)
        }
      }
    case .unauthorized:
      reject(code: "ESCPOS_BLE_PERMISSION", message: "Autorisez l'accès Bluetooth dans les réglages iOS.")
    case .poweredOff:
      reject(code: "ESCPOS_BLE_OFF", message: "Activez le Bluetooth sur votre iPhone ou iPad.")
    case .unsupported:
      reject(code: "ESCPOS_BLE_UNSUPPORTED", message: "Bluetooth LE non pris en charge sur cet appareil.")
    default:
      break
    }
  }

  func centralManager(
    _ central: CBCentralManager,
    didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any],
    rssi RSSI: NSNumber
  ) {
    if mode == "scan" {
      let name = peripheral.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? ""
      if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return }
      discovered[peripheral.identifier] = [
        "id": peripheral.identifier.uuidString,
        "name": name,
        "address": peripheral.identifier.uuidString,
        "rssi": RSSI.intValue,
      ]
    } else if mode == "send", peripheral.identifier == targetId {
      central.stopScan()
      activePeripheral = peripheral
      peripheral.delegate = self
      central.connect(peripheral, options: nil)
    }
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    peripheral.discoverServices(nil)
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    reject(code: "ESCPOS_BLE_CONNECT", message: error?.localizedDescription ?? "Connexion BLE impossible.")
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    if let error = error {
      reject(code: "ESCPOS_BLE_SERVICE", message: error.localizedDescription)
      return
    }
    guard let services = peripheral.services, !services.isEmpty else {
      reject(code: "ESCPOS_BLE_NO_SERVICE", message: "Aucun service BLE trouvé sur cette imprimante.")
      return
    }
    for service in services {
      peripheral.discoverCharacteristics(nil, for: service)
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard mode == "send", let data = payload, !finished else { return }
    guard let chars = service.characteristics else { return }

    let serviceMatch = knownThermalServiceUUIDs.contains(service.uuid.uuidString.uppercased())
    let preferred = chars.first { ch in
      let id = ch.uuid.uuidString.uppercased()
      let writable = ch.properties.contains(.write) || ch.properties.contains(.writeWithoutResponse)
      return writable && (knownThermalCharUUIDs.contains(id) || serviceMatch)
    }
    let fallback = chars.first { ch in
      ch.properties.contains(.write) || ch.properties.contains(.writeWithoutResponse)
    }
    guard let target = preferred ?? fallback else { return }

    let writeType: CBCharacteristicWriteType = target.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
    let chunkSize = 180
    var offset = 0
    while offset < data.count {
      let end = min(offset + chunkSize, data.count)
      let chunk = data.subdata(in: offset..<end)
      peripheral.writeValue(chunk, for: target, type: writeType)
      offset = end
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(350)) { [weak self] in
      guard let self = self else { return }
      self.central.cancelPeripheralConnection(peripheral)
      self.resolve(true)
    }
  }
}

public class StockmanEscPosModule: Module {
  private var activeBleClient: BlePrinterClient?

  public func definition() -> ModuleDefinition {
    Name("StockmanEscPos")

    Function("isAvailable") {
      return true
    }

    AsyncFunction("sendTcp") { (host: String, port: Int, base64Data: String, timeoutMs: Int, promise: Promise) in
      guard let data = Data(base64Encoded: base64Data) else {
        promise.reject("ESCPOS_DATA_ERROR", "Données d'impression invalides.", nil)
        return
      }
      guard let nwPort = NWEndpoint.Port(rawValue: UInt16(max(1, min(port, 65535)))) else {
        promise.reject("ESCPOS_PORT_ERROR", "Port TCP invalide.", nil)
        return
      }
      let connection = NWConnection(host: NWEndpoint.Host(host.trimmingCharacters(in: .whitespacesAndNewlines)), port: nwPort, using: .tcp)
      var finished = false
      let queue = DispatchQueue(label: "com.stockman.escpos.tcp")
      let timeout = DispatchWorkItem {
        guard !finished else { return }
        finished = true
        connection.cancel()
        promise.reject("ESCPOS_TCP_TIMEOUT", "Délai dépassé : vérifiez l'adresse IP et que l'imprimante est sur le même Wi-Fi.", nil)
      }
      queue.asyncAfter(deadline: .now() + .milliseconds(max(1500, min(timeoutMs, 15000))), execute: timeout)

      connection.stateUpdateHandler = { state in
        switch state {
        case .ready:
          connection.send(content: data, completion: .contentProcessed { error in
            guard !finished else { return }
            finished = true
            timeout.cancel()
            connection.cancel()
            if let error = error {
              promise.reject("ESCPOS_TCP_SEND", error.localizedDescription, error)
            } else {
              promise.resolve(true)
            }
          })
        case .failed(let error):
          guard !finished else { return }
          finished = true
          timeout.cancel()
          connection.cancel()
          promise.reject("ESCPOS_TCP_FAILED", error.localizedDescription, error)
        default:
          break
        }
      }
      connection.start(queue: queue)
    }

    AsyncFunction("listBondedBluetoothDevices") { (promise: Promise) in
      let client = BlePrinterClient()
      self.activeBleClient = client
      client.scan(durationMs: 4000, promise: promise)
    }

    AsyncFunction("scanBlePrinters") { (durationMs: Int, promise: Promise) in
      let client = BlePrinterClient()
      self.activeBleClient = client
      client.scan(durationMs: durationMs, promise: promise)
    }

    AsyncFunction("sendBle") { (peripheralId: String, base64Data: String, promise: Promise) in
      guard let data = Data(base64Encoded: base64Data) else {
        promise.reject("ESCPOS_DATA_ERROR", "Données d'impression invalides.", nil)
        return
      }
      let client = BlePrinterClient()
      self.activeBleClient = client
      client.send(peripheralId: peripheralId, data: data, promise: promise)
    }
  }
}
