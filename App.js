import React, { useState, useEffect, useRef, } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, ImageBackground, TouchableOpacity, AppState } from 'react-native';
import Pairing from './Pairing';
import { BleManager } from 'react-native-ble-plx';
import { btoa, atob } from "react-native-quick-base64";
import { AnimatedCircularProgress } from "react-native-circular-progress";

//import splash from "./assets/CTsplashBlack1.png";
import image from "./assets/cieloAtacama.png";

// Note: don't instantiate BleManager at module top-level. Some environments
// (Expo Go or before native modules are ready) can make the native module
// reference null which causes `new NativeEventEmitter(null)` errors. We'll
// create the manager inside the component after mount instead.

const SERVICE_UUID = "4fafc201-1fb5-459e-8fcc-c5c9c331914b";
const BT_DATA_CHAR_UUID = "beefcafe-36e1-4688-b7f5-00000000000b";
// The device name we target for automatic searches. It's now stateful so
// Pairing can update it when the user selects a device.
const DEFAULT_DEVICE_NAME = "NoDevice";

export default function App() {
  const [deviceID, setDeviceID] = useState(null);
  const [deviceName, setDeviceName] = useState(DEFAULT_DEVICE_NAME);
  const [stepCount, setStepCount] = useState(0);
  const [stepDataChar, setStepDataChar] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("BLE off");
  const [bleState, setBleState] = useState(null);
  const [isBleActive, setIsBleActive] = useState(false);
  const [volume, setVolume] = useState(0);
  const [plusPressed, setPlusPressed] = useState(false);
  const [minusPressed, setMinusPressed] = useState(false);
  const [blePressed, setBlePressed] = useState(false);
  const [findPressed, setFindPressed] = useState(false);
  const [showPairing, setShowPairing] = useState(false);

  // Send a base64-encoded volume value over BLE using the discovered characteristic
  const sendVolumeOverBle = async (val) => {
    try {
      if (!stepDataChar) {
        console.warn('No characteristic available to write volume');
        return;
      }
      const payload = btoa(String(val));
      if (stepDataChar.writeWithResponse) {
        await stepDataChar.writeWithResponse(payload);
      } else if (stepDataChar.writeWithoutResponse) {
        await stepDataChar.writeWithoutResponse(payload);
      } else {
        // Fallback to using manager if characteristic object doesn't expose write
        const mgr = bleManagerRef.current;
        if (mgr && deviceID) {
          await mgr.writeCharacteristicWithResponseForDevice(
            deviceID,
            SERVICE_UUID,
            BT_DATA_CHAR_UUID,
            payload
          );
        } else {
          console.warn('Cannot write volume: no write method available and manager/device missing');
        }
      }
      console.log('Sent volume over BLE:', val);
    } catch (e) {
      console.warn('Failed to send volume over BLE:', e);
    }
  };

  // Change volume by delta, clamp between 0 and 60, and send over BLE when changed
  const changeVolume = (delta) => {
    setVolume((prev) => {
      const next = Math.max(0, Math.min(60, prev + delta));
      if (next !== prev) {
        // Only try to send if connected
        if (deviceRef.current && connectionStatus === 'Connected') {
          sendVolumeOverBle(next);
        } else {
          console.log('Volume changed locally, not connected — will not send:', next);
        }
      }
      return next;
    });
  };

  const chargePercentage = ((stepCount-330) * 1.11111111111111);

  const deviceRef = useRef(null);
  const bleManagerRef = useRef(null);
  const appState = useRef(AppState.currentState);

  // Helper to read advertised/local name from a device. Prefer localName or
  // localNames (array) when available, then fall back to `name`.
  const getAdvertisedName = (d) => {
    if (!d) return '';
    if (d.localName) return d.localName;
    if (d.localNames && Array.isArray(d.localNames) && d.localNames.length) return d.localNames[0];
    return d.name || '';
  };

  // Initialize BleManager after component mounts so native modules are ready.
  useEffect(() => {
    try {
      bleManagerRef.current = new BleManager();
      // Monitor BLE state changes
      const subscription = bleManagerRef.current.onStateChange((state) => {
        setBleState(state);
        if (state === 'PoweredOn') {
          if (isBleActive) {
            setConnectionStatus('BLE ready, searching...');
            searchAndConnectToDevice();
          } else {
            setConnectionStatus('BLE off');
          }
        } else {
          setConnectionStatus(`BLE state: ${state}`);
        }
      }, true);
      return () => {
        subscription.remove();
        try {
          if (bleManagerRef.current && bleManagerRef.current.destroy) {
            bleManagerRef.current.destroy();
          }
        } catch (e) {
          // ignore cleanup errors
        }
        bleManagerRef.current = null;
      };
    } catch (e) {
      console.warn('Failed to create BleManager:', e);
    }
  }, [isBleActive]);

  // Pause BLE activity when the app goes to background/inactive, and
  // optionally resume scanning when it becomes active again.
  useEffect(() => {
    const handleAppStateChange = (nextAppState) => {
      const mgr = bleManagerRef.current;

      // Transition: active -> background/inactive
      if (appState.current.match(/active/) && nextAppState.match(/inactive|background/)) {
        // Stop scanning
        if (mgr && mgr.stopDeviceScan) {
          try {
            mgr.stopDeviceScan();
          } catch (e) {
            console.warn('Error stopping device scan on background:', e);
          }
        }

        // Cancel active connection
        if (deviceRef.current && deviceRef.current.cancelConnection) {
          deviceRef.current.cancelConnection().catch((e) => {
            // ignore errors during background disconnect
            console.warn('Error cancelling connection on background:', e);
          });
        }

        setConnectionStatus('App backgrounded — BLE stopped');
      }

      // Transition: background/inactive -> active
      if (appState.current.match(/inactive|background/) && nextAppState === 'active') {
        // If user has BLE active and radio is powered on, restart scanning
        if (isBleActive && bleState === 'PoweredOn') {
          setConnectionStatus('BLE ready, searching...');
          searchAndConnectToDevice();
        }
      }

      appState.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [bleState, isBleActive]);

  const searchAndConnectToDevice = () => {
    const mgr = bleManagerRef.current;
    if (!mgr) {
      console.warn('BLE manager not ready yet');
      setConnectionStatus('BLE manager not ready');
      return;
    }
    if (bleState !== 'PoweredOn') {
      setConnectionStatus(`BLE not powered on: ${bleState}`);
      return;
    }

    mgr.startDeviceScan(null, null, (error, device) => {
      if (error) {
        console.error(error);
        setConnectionStatus('Error searching for devices');
        return;
      }
      // match the device name state (allows Pairing to change the target)
      const advName = getAdvertisedName(device);
      if (device && advName === deviceName) {
        mgr.stopDeviceScan();
        setConnectionStatus('Connecting...');
        connectToDevice(device);
      }
    });
  };

  useEffect(() => {
    const mgr = bleManagerRef.current;
    let subscription = { remove: () => {} };
    if (mgr && mgr.onDeviceDisconnected) {
      subscription = mgr.onDeviceDisconnected(deviceID, (error, device) => {
        if (error) {
          console.log('Disconnected with error:', error);
        }
        setConnectionStatus('Disconnected');
        console.log('Disconnected device');
        setStepCount(0); // Reset the step count
        if (deviceRef.current && isBleActive) {
          setConnectionStatus('Reconnecting...');
          connectToDevice(deviceRef.current)
            .then(() => setConnectionStatus('Connected'))
            .catch((error) => {
              console.log('Reconnection failed: ', error);
              setConnectionStatus('Reconnection failed');
            });
        }
      });
    } else {
      console.warn('BLE manager not available for onDeviceDisconnected subscription');
    }
    return () => subscription.remove();
  }, [deviceID, isBleActive]);

  const connectToDevice = (device) => {
    return device
      .connect()
      .then((device) => {
        setDeviceID(device.id);
        setConnectionStatus("Connected");
        deviceRef.current = device;
        return device.discoverAllServicesAndCharacteristics();
      })
      .then((device) => {
        return device.services();
      })
      .then((services) => {
        let service = services.find((service) => service.uuid === SERVICE_UUID);
        return service.characteristics();
      })
      .then((characteristics) => {
        let stepDataCharacteristic = characteristics.find(
          (char) => char.uuid === BT_DATA_CHAR_UUID
        );
        setStepDataChar(stepDataCharacteristic);
        stepDataCharacteristic.monitor((error, char) => {
          if (error) {
            console.error(error);
            return;
          }
          const rawStepData = atob(char.value);
          console.log("Received step data:", rawStepData);
          setStepCount(rawStepData);
        });
      })
      .catch((error) => {
        console.log(error);
        setConnectionStatus("Error in Connection");
      });
  };

  const toggleBle = () => {
    if (!isBleActive) {
      setIsBleActive(true);
      if (bleState === 'PoweredOn') {
        setConnectionStatus('BLE ready, searching...');
        searchAndConnectToDevice();
      } else {
        setConnectionStatus('BLE not powered on');
      }
    } else {
      setIsBleActive(false);
      const mgr = bleManagerRef.current;
      if (mgr) {
        mgr.stopDeviceScan();
        if (deviceRef.current) {
          deviceRef.current.cancelConnection();
        }
      }
      setConnectionStatus('BLE off');
      setStepCount(0);
      setDeviceID(null);
      deviceRef.current = null;
    }
  };

  // Show pairing page
  const findDevice = () => setShowPairing(true);

  const getBorderColor = () => {
    if (connectionStatus === 'Connected') return 'green';
    if (connectionStatus === 'Disconnected') return 'red';
    if (connectionStatus === 'BLE off') return 'black';
    return 'orange';
  };

  if (showPairing) {
    return (
      <Pairing
        bleManagerRef={bleManagerRef}
        onClose={() => setShowPairing(false)}
        deviceSelected={deviceName && deviceName !== DEFAULT_DEVICE_NAME}
        onConnect={(device) => {
          setShowPairing(false);
          setConnectionStatus('Connecting...');
          // Save the chosen device name so automatic searches target it
          if (device) setDeviceName(getAdvertisedName(device));
          // Kick off connection flow
          connectToDevice(device);
        }}
      />
    );
  }

  return (
  <ImageBackground source={image} style={styles.container}>
    <View style={styles.contentWrapper}>
      <View style={styles.topTitle}>
        <View style={styles.stepTitleWrapper}>
          <Text style={styles.title}>Battery</Text>
        </View>
      </View>

      {/* Static step display (no animation) */}
      <View style={styles.stepWrapper}>
        <Text style={styles.percent}>
          {connectionStatus === 'Connected' ? `${Math.round(chargePercentage)}%` : '---'}
        </Text>
        <Text style={styles.steps}>{stepCount}mV</Text>
      </View>

      {/* Volume controls: two circular buttons (+ and -) centered horizontally */}
      <View style={styles.volumeContainer}>
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.volumeButton,
            plusPressed ? styles.volumeButtonPressed : null,
          ]}
          accessibilityLabel="Increase volume"
    onPress={() => changeVolume(1)}
          onPressIn={() => setPlusPressed(true)}
          onPressOut={() => setPlusPressed(false)}
        >
          <View style={[styles.metallicFace, plusPressed && styles.metallicFacePressed]} />
          <Text style={[styles.volumeButtonText, plusPressed && styles.volumeButtonTextPressed]}>+</Text>
        </TouchableOpacity>

        <Text style={styles.volumeValue}>{volume}</Text>

        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.volumeButton,
            minusPressed ? styles.volumeButtonPressed : null,
          ]}
          accessibilityLabel="Decrease volume"
    onPress={() => changeVolume(-1)}
          onPressIn={() => setMinusPressed(true)}
          onPressOut={() => setMinusPressed(false)}
        >
          <View style={[styles.metallicFace, minusPressed && styles.metallicFacePressed]} />
          <Text style={[styles.volumeButtonText, minusPressed && styles.volumeButtonTextPressed]}>−</Text>
        </TouchableOpacity>
      </View>
    </View>

    <TouchableOpacity
      activeOpacity={1}
      style={[
        styles.bottomWrapper,
        blePressed ? styles.volumeButtonPressed : null,
        { borderWidth: 2, borderColor: getBorderColor() },
      ]}
      onPress={toggleBle}
      onPressIn={() => setBlePressed(true)}
      onPressOut={() => setBlePressed(false)}
    >
      <View style={[styles.bleMetallicFace, blePressed && styles.metallicFacePressed]} />
      <Text style={[styles.connectionStatus, blePressed && styles.volumeButtonTextPressed]}>
        {connectionStatus}
      </Text>
    </TouchableOpacity>

    {/* Small find device button under BLE button */}
    <TouchableOpacity
      activeOpacity={1}
      style={[
        styles.bottomWrapperSmall,
        findPressed ? styles.volumeButtonPressed : null,
        { borderWidth: 1, borderColor: deviceName && deviceName !== DEFAULT_DEVICE_NAME ? 'green' : '#666' },
      ]}
      onPress={findDevice}
      onPressIn={() => setFindPressed(true)}
      onPressOut={() => setFindPressed(false)}
    >
      <View style={[styles.bleMetallicFaceSmall, findPressed && styles.metallicFacePressed]} />
      <Text style={[styles.findButtonText, findPressed && styles.volumeButtonTextPressed]}>
        {deviceName && deviceName !== DEFAULT_DEVICE_NAME ? deviceName : 'find device'}
      </Text>
    </TouchableOpacity>
  </ImageBackground>
);
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  contentWrapper: {
    flex: 1,
    justifyContent: "flex-start",
    alignItems: "center",
    paddingTop: 40,
    width: "100%",
  },
  topTitle: {
    paddingVertical: 10,
    width: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  stepTitleWrapper: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(251, 151, 92, 0.5)",
    borderRadius: 15,
  },
  title: {
    fontSize: 18,
    paddingVertical: 5,
    paddingHorizontal: 20,
    color: "white",
  },
  stepWrapper: {
    justifyContent: "center",
    alignItems: "flex-end",
  },
  steps: {
    fontSize: 18,
    color: "white",
    fontWeight: "bold",
    fontFamily: "Verdana",
  },
  percent: {
    fontSize: 48,
    color: "white",
    marginTop: 10,
  },
  bottomWrapper: {
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "transparent",
    marginBottom: 80,
    height: "15%",
    borderRadius: 20,
    width: "90%",
  },
  connectionStatus: {
    fontSize: 20,

    color: "white",
    fontWeight: "bold",
    fontFamily: "System",
  },
  volumeContainer: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
  },
  volumeButton: {
    width: 64, // ~10mm on mdpi devices
    height: 64,
    borderRadius: 32,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center',
    marginVertical: 6,
    // shadows for iOS
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    // elevation for Android
    elevation: 6,
  },
  volumeButtonPressed: {
    transform: [{ translateY: 1 }, { scale: 0.98 }],
  },
  metallicFace: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#c3c7cb',
    borderWidth: 1,
    borderColor: '#8f9498',
    // highlight/top edge
    borderTopColor: '#ffffff',
    borderLeftColor: '#e6e9ec',
    // darker bottom edge
    borderBottomColor: '#8b8f93',
    borderRightColor: '#9aa0a6',
    // inner shine
    shadowColor: '#fff',
    shadowOffset: { width: -2, height: -2 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
  },
  metallicFacePressed: {
    backgroundColor: '#9aa0a6',
    borderTopColor: '#bfc4c7',
    borderBottomColor: '#6f7376',
    shadowOpacity: 0.05,
    transform: [{ translateY: 1 }],
  },
  volumeButtonText: {
    fontSize: 32,
    color: 'white',
    fontWeight: 'bold',
  },
  volumeButtonTextPressed: {
    color: '#f0f0f0',
  },
  bleMetallicFace: {
    position: 'absolute',
    left: '4%',
    right: '4%',
    top: '8%',
    bottom: '8%',
    borderRadius: 16,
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
  bleMetallicFaceSmall: {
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
  bottomWrapperSmall: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
    marginBottom: 150,
    height: '7.5%',
    borderRadius: 12,
    width: '60%',
    alignSelf: 'center',
  },
  findButtonText: {
    fontSize: 14,
    color: 'white',
    fontWeight: '600',
    textTransform: 'lowercase',
  },
  volumeValue: {
    fontSize: 24,
    color: 'white',
    marginVertical: 6,
  },
});