package com.stockman.escpos

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors

private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

class StockmanEscPosModule : Module() {
  private val executor = Executors.newSingleThreadExecutor()

  private fun hasBluetoothConnectPermission(): Boolean {
    val context = appContext.reactContext ?: return false
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      ContextCompat.checkSelfPermission(context, Manifest.permission.BLUETOOTH_CONNECT) ==
        PackageManager.PERMISSION_GRANTED
    } else {
      true
    }
  }

  @SuppressLint("MissingPermission")
  override fun definition() = ModuleDefinition {
    Name("StockmanEscPos")

    Function("isAvailable") {
      true
    }

    AsyncFunction("sendTcp") { host: String, port: Int, base64Data: String, timeoutMs: Int, promise: Promise ->
      executor.execute {
        var socket: Socket? = null
        try {
          val bytes = Base64.decode(base64Data, Base64.DEFAULT)
          val timeout = timeoutMs.coerceIn(1000, 15000)
          socket = Socket()
          socket.connect(InetSocketAddress(host.trim(), port), timeout)
          socket.soTimeout = timeout
          val out: OutputStream = socket.getOutputStream()
          out.write(bytes)
          out.flush()
          Thread.sleep(100)
          promise.resolve(true)
        } catch (err: Exception) {
          promise.reject("ESCPOS_TCP_ERROR", err.message ?: "Impossible de joindre l'imprimante réseau.", err)
        } finally {
          try {
            socket?.close()
          } catch (_: Exception) {}
        }
      }
    }

    AsyncFunction("listBondedBluetoothDevices") { promise: Promise ->
      try {
        if (!hasBluetoothConnectPermission()) {
          promise.reject("ESCPOS_BT_PERMISSION", "Autorisez l'accès Bluetooth pour lister les imprimantes appairées.", null)
          return@AsyncFunction
        }
        val context = appContext.reactContext
        val btManager = context?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = btManager?.adapter
        if (adapter == null) {
          promise.resolve(emptyList<Map<String, Any>>())
          return@AsyncFunction
        }
        if (!adapter.isEnabled) {
          promise.reject("ESCPOS_BT_DISABLED", "Activez le Bluetooth sur votre appareil.", null)
          return@AsyncFunction
        }
        val devices = adapter.bondedDevices.orEmpty().map { device ->
          mapOf(
            "id" to (device.address ?: ""),
            "name" to (device.name ?: device.address ?: "Périphérique Bluetooth"),
            "address" to (device.address ?: "")
          )
        }
        promise.resolve(devices)
      } catch (err: Exception) {
        promise.reject("ESCPOS_BT_LIST_ERROR", err.message ?: "Impossible de lire les appareils Bluetooth.", err)
      }
    }

    AsyncFunction("sendBluetoothClassic") { address: String, base64Data: String, promise: Promise ->
      executor.execute {
        var btSocket: android.bluetooth.BluetoothSocket? = null
        try {
          if (!hasBluetoothConnectPermission()) {
            promise.reject("ESCPOS_BT_PERMISSION", "Autorisez l'accès Bluetooth pour imprimer.", null)
            return@execute
          }
          val context = appContext.reactContext
          val btManager = context?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
          val adapter = btManager?.adapter
            ?: throw IllegalStateException("Bluetooth indisponible sur cet appareil.")
          if (!adapter.isEnabled) {
            throw IllegalStateException("Activez le Bluetooth sur votre appareil.")
          }
          val device = adapter.getRemoteDevice(address.trim())
          try {
            adapter.cancelDiscovery()
          } catch (_: Exception) {}
          btSocket = device.createRfcommSocketToServiceRecord(SPP_UUID)
          btSocket.connect()
          val bytes = Base64.decode(base64Data, Base64.DEFAULT)
          val out = btSocket.outputStream
          val chunkSize = 512
          var offset = 0
          while (offset < bytes.size) {
            val end = minOf(offset + chunkSize, bytes.size)
            out.write(bytes, offset, end - offset)
            out.flush()
            offset = end
          }
          Thread.sleep(200)
          promise.resolve(true)
        } catch (err: Exception) {
          promise.reject("ESCPOS_BT_SEND_ERROR", err.message ?: "Impossible d'envoyer le ticket en Bluetooth.", err)
        } finally {
          try {
            btSocket?.close()
          } catch (_: Exception) {}
        }
      }
    }
  }
}
