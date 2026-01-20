import React, { useState, useEffect, useRef, } from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, ImageBackground } from 'react-native';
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


export default function App() {
  const [deviceID, setDeviceID] = useState(null);
  const [stepCount, setStepCount] = useState(0);
  const [stepDataChar, setStepDataChar] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState("Searching...");
  const [bleState, setBleState] = useState(null);

  const progress = (stepCount / 1000) * 100;

  const deviceRef = useRef(null);
  const bleManagerRef = useRef(null);

  // Initialize BleManager after component mounts so native modules are ready.
  useEffect(() => {
    try {
      bleManagerRef.current = new BleManager();
      // Monitor BLE state changes
      const subscription = bleManagerRef.current.onStateChange((state) => {
        setBleState(state);
        if (state === 'PoweredOn') {
          setConnectionStatus('BLE ready, searching...');
          searchAndConnectToDevice();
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
  }, []);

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
      if (device && device.name === 'BT_Connect') {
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
        if (deviceRef.current) {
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
  }, [deviceID]);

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
        if (deviceRef.current) {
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
  }, [deviceID]);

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
          {`${Math.round(progress)}%`}
        </Text>
        <Text style={styles.steps}>{stepCount}v</Text>
        </View>
    </View>

    <View style={styles.bottomWrapper}>
      <Text style={styles.connectionStatus}>
        {connectionStatus}
      </Text>
    </View>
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
    backgroundColor: "rgba(246, 243, 243, 0.5)",
    marginBottom: 150,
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
});