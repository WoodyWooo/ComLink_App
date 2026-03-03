import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, FlatList } from 'react-native';

// A lightweight pairing page that lists discovered BLE devices. It expects
// a bleManagerRef prop (a ref to a BleManager instance). It does not try to
// connect — only lists devices found during a scan.
export default function Pairing({ bleManagerRef, onClose, onConnect, deviceSelected = false }) {
  const [devices, setDevices] = useState([]);

  // Helper: read the advertised/local name from a device object.
  // Some platforms expose `localName` or `localNames` (array) from advertisement
  // data. Fall back to `name` when those aren't available.
  const getAdvertisedName = (d) => {
    if (!d) return '';
    if (d.localName) return d.localName;
    if (d.localNames && Array.isArray(d.localNames) && d.localNames.length) return d.localNames[0];
    return d.name || '';
  };

  useEffect(() => {
    const mgr = bleManagerRef && bleManagerRef.current;
    let seen = new Map();
    if (!mgr || !mgr.startDeviceScan) {
      console.warn('BLE manager not available for pairing page');
      return;
    }

    // Only collect devices whose name begins with the ComLink_ prefix.
    mgr.startDeviceScan(null, null, (error, device) => {
      if (error) {
        console.warn('Scan error on pairing page:', error);
        return;
      }
      if (!device || !device.id) return;
      // Filter: only show ComLink_ devices using the advertised/local name
      const advName = getAdvertisedName(device);
      if (!advName || !advName.startsWith('ComLink_')) return;
      if (!seen.has(device.id)) {
        seen.set(device.id, device);
        setDevices(Array.from(seen.values()));
      }
    });

    return () => {
      try {
        mgr.stopDeviceScan();
      } catch (e) {
        // ignore
      }
    };
  }, [bleManagerRef]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Pairing</Text>
      </View>

      <FlatList
        data={devices}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.deviceRow}>
            <View style={styles.deviceInfo}>
              <Text style={styles.deviceName}>{item.name || '<unknown>'}</Text>
              <Text style={styles.deviceId}>{item.id}</Text>
            </View>
            <TouchableOpacity
              style={styles.connectButton}
              onPress={() => {
                // Call back to parent to connect and close
                if (onConnect) onConnect(item);
                if (onClose) onClose();
              }}
            >
              <View style={styles.connectFace} />
              <Text style={styles.connectText}>Connect</Text>
            </TouchableOpacity>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>No devices discovered yet</Text>}
        contentContainerStyle={{ padding: 16 }}
      />

      <View style={styles.footer}>
        <TouchableOpacity
          style={[
            styles.backButton,
            { borderWidth: 1, borderColor: deviceSelected ? 'green' : '#666' },
          ]}
          onPress={onClose}
        >
          <View style={styles.metallicFaceSmall} />
          <Text style={styles.backText}>Back</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b1220' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  title: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  /* removed orphaned closeButton/closeText */
  deviceRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#222', paddingHorizontal: 4 },
  deviceName: { color: 'white', fontSize: 16 },
  deviceId: { color: '#aaa', fontSize: 12, marginTop: 4 },
  empty: { color: '#999', textAlign: 'center', marginTop: 40 },
  footer: { padding: 16, alignItems: 'center' },
  backButton: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
    marginBottom: 1,
    height: '27.5%',
    borderRadius: 12,
    width: '70%',
    alignSelf: 'center',
  },
  backText: { color: 'white', fontWeight: '600', fontSize: 14, textTransform: 'lowercase' },
  metallicFaceSmall: {
    position: 'absolute',
    left: '10%',
    right: '10%',
    top: '12%',
    bottom: '12%',
    borderRadius: 10,
    backgroundColor: '#c3c7cb',
    borderWidth: 1,
    borderColor: '#8f9498',
    borderTopColor: '#ffffff',
    borderLeftColor: '#e6e9ec',
    borderBottomColor: '#8b8f93',
    borderRightColor: '#9aa0a6',
    shadowColor: '#fff',
    shadowOffset: { width: -2, height: -2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  deviceInfo: { flex: 1 },
  connectButton: { width: 96, height: 36, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  connectFace: { position: 'absolute', left: 2, right: 2, top: 2, bottom: 2, borderRadius: 6, backgroundColor: '#c3c7cb', borderWidth: 1, borderColor: '#8f9498', borderTopColor: '#fff', borderLeftColor: '#e6e9ec' },
  connectText: { color: '#051014', fontWeight: '600' },
});
