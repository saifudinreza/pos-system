package com.sikasirai.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

/**
 * KasirPrinter, cetak struk ke printer thermal Bluetooth (ESC/POS).
 *
 * Printer thermal 58/80mm yang umum dipakai UMKM memakai Bluetooth Classic
 * profil SPP (serial), bukan BLE. Printer harus di-pair dulu lewat
 * Pengaturan Bluetooth Android; plugin ini hanya membaca daftar perangkat
 * yang sudah di-pair lalu mengirim byte mentah.
 *
 * Dipanggil dari web (sikasirai.com) lewat bridge Capacitor:
 *   Capacitor.nativePromise("KasirPrinter", "listPaired", {})
 *   Capacitor.nativePromise("KasirPrinter", "print", { address, data })  // data = base64 ESC/POS
 */
@CapacitorPlugin(
    name = "KasirPrinter",
    permissions = {
        @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bluetooth")
    }
)
public class KasirPrinterPlugin extends Plugin {

    /** UUID standar Serial Port Profile. */
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    /** Satu koneksi printer dalam satu waktu (cetak berurutan). */
    private final Object printLock = new Object();

    // ── Izin ───────────────────────────────────────────────────────────────

    /** Android 12+ butuh izin runtime BLUETOOTH_CONNECT; versi lama tidak. */
    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    @PermissionCallback
    private void bluetoothPermsCallback(PluginCall call) {
        if (needsPermission()) {
            call.reject("Izin Bluetooth ditolak. Aktifkan di Pengaturan > Aplikasi > SiKasirAI > Izin.", "PERMISSION_DENIED");
            return;
        }
        if ("listPaired".equals(call.getMethodName())) {
            doListPaired(call);
        } else {
            doPrint(call);
        }
    }

    private BluetoothAdapter adapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager != null ? manager.getAdapter() : null;
    }

    /** Cek adapter ada & menyala; reject dengan pesan yang bisa ditampilkan ke kasir. */
    private BluetoothAdapter readyAdapter(PluginCall call) {
        BluetoothAdapter adapter = adapter();
        if (adapter == null) {
            call.reject("Perangkat ini tidak punya Bluetooth.", "NO_BLUETOOTH");
            return null;
        }
        if (!adapter.isEnabled()) {
            call.reject("Bluetooth mati. Nyalakan Bluetooth dulu.", "BLUETOOTH_OFF");
            return null;
        }
        return adapter;
    }

    // ── listPaired ─────────────────────────────────────────────────────────

    /** Daftar perangkat Bluetooth yang sudah di-pair: [{ name, address }]. */
    @PluginMethod
    public void listPaired(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias("bluetooth", call, "bluetoothPermsCallback");
            return;
        }
        doListPaired(call);
    }

    @SuppressLint("MissingPermission")
    private void doListPaired(PluginCall call) {
        BluetoothAdapter adapter = readyAdapter(call);
        if (adapter == null) return;

        JSArray devices = new JSArray();
        for (BluetoothDevice device : adapter.getBondedDevices()) {
            JSObject item = new JSObject();
            item.put("name", device.getName() != null ? device.getName() : device.getAddress());
            item.put("address", device.getAddress());
            devices.put(item);
        }
        JSObject result = new JSObject();
        result.put("devices", devices);
        call.resolve(result);
    }

    // ── print ──────────────────────────────────────────────────────────────

    /** Kirim byte ESC/POS (base64) ke printer dengan alamat MAC tertentu. */
    @PluginMethod
    public void print(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias("bluetooth", call, "bluetoothPermsCallback");
            return;
        }
        doPrint(call);
    }

    private void doPrint(PluginCall call) {
        String address = call.getString("address");
        String data = call.getString("data");
        if (address == null || data == null) {
            call.reject("address dan data wajib diisi.", "BAD_ARGS");
            return;
        }

        BluetoothAdapter adapter = readyAdapter(call);
        if (adapter == null) return;

        final byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("Data struk tidak valid.", "BAD_ARGS");
            return;
        }

        // Koneksi Bluetooth memblokir, jangan di thread UI
        new Thread(() -> {
            synchronized (printLock) {
                try {
                    send(adapter, address, bytes);
                    call.resolve();
                } catch (IllegalArgumentException e) {
                    call.reject("Alamat printer tidak valid.", "BAD_ADDRESS");
                } catch (SecurityException e) {
                    call.reject("Izin Bluetooth belum diberikan.", "PERMISSION_DENIED");
                } catch (IOException e) {
                    call.reject("Gagal terhubung ke printer. Pastikan printer menyala dan dekat dengan HP.", "CONNECT_FAILED", e);
                }
            }
        }).start();
    }

    @SuppressLint("MissingPermission")
    private void send(BluetoothAdapter adapter, String address, byte[] bytes) throws IOException {
        BluetoothDevice device = adapter.getRemoteDevice(address);
        BluetoothSocket socket = null;
        try {
            try {
                socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            } catch (IOException secureFailed) {
                // Sebagian printer murah hanya menerima koneksi tanpa enkripsi
                closeQuietly(socket);
                socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                socket.connect();
            }
            OutputStream out = socket.getOutputStream();
            // Kirim per potongan supaya buffer printer tidak meluap
            int chunk = 512;
            for (int i = 0; i < bytes.length; i += chunk) {
                out.write(bytes, i, Math.min(chunk, bytes.length - i));
                out.flush();
                sleep(20);
            }
            // Beri waktu printer mengosongkan buffer sebelum koneksi ditutup
            sleep(300);
        } finally {
            closeQuietly(socket);
        }
    }

    private static void closeQuietly(BluetoothSocket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
