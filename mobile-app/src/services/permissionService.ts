import { Platform, Alert, Linking } from 'react-native';
import {
  PERMISSIONS,
  RESULTS,
  request,
  check,
  requestMultiple,
  openSettings,
} from 'react-native-permissions';
import { PermissionStatus } from '../types';

class PermissionService {
  // Get platform-specific permissions
  private getPermissions() {
    if (Platform.OS === 'ios') {
      return {
        camera: PERMISSIONS.IOS.CAMERA,
        microphone: PERMISSIONS.IOS.MICROPHONE,
        photoLibrary: PERMISSIONS.IOS.PHOTO_LIBRARY,
      };
    } else {
      return {
        camera: PERMISSIONS.ANDROID.CAMERA,
        microphone: PERMISSIONS.ANDROID.RECORD_AUDIO,
        storage: PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE,
        writeStorage: PERMISSIONS.ANDROID.WRITE_EXTERNAL_STORAGE,
      };
    }
  }

  // Check all required permissions
  async checkPermissions(): Promise<PermissionStatus> {
    const permissions = this.getPermissions();
    const results: PermissionStatus = {
      camera: false,
      storage: false,
      microphone: false,
    };

    try {
      // Check camera permission
      const cameraResult = await check(permissions.camera);
      results.camera = cameraResult === RESULTS.GRANTED;

      // Check microphone permission
      const micResult = await check(permissions.microphone);
      results.microphone = micResult === RESULTS.GRANTED;

      // Check storage permissions
      if (Platform.OS === 'ios') {
        const photoResult = await check(permissions.photoLibrary);
        results.storage = photoResult === RESULTS.GRANTED;
      } else {
        const storageResult = await check(permissions.storage);
        const writeStorageResult = await check(permissions.writeStorage);
        results.storage = storageResult === RESULTS.GRANTED && writeStorageResult === RESULTS.GRANTED;
      }

      return results;
    } catch (error) {
      console.error('Error checking permissions:', error);
      return results;
    }
  }

  // Request all required permissions
  async requestPermissions(): Promise<PermissionStatus> {
    const permissions = this.getPermissions();
    const results: PermissionStatus = {
      camera: false,
      storage: false,
      microphone: false,
    };

    try {
      let permissionsToRequest: any[] = [];

      if (Platform.OS === 'ios') {
        permissionsToRequest = [
          permissions.camera,
          permissions.microphone,
          permissions.photoLibrary,
        ];
      } else {
        permissionsToRequest = [
          permissions.camera,
          permissions.microphone,
          permissions.storage,
          permissions.writeStorage,
        ];
      }

      const requestResults = await requestMultiple(permissionsToRequest);

      // Parse results
      results.camera = requestResults[permissions.camera] === RESULTS.GRANTED;
      results.microphone = requestResults[permissions.microphone] === RESULTS.GRANTED;

      if (Platform.OS === 'ios') {
        results.storage = requestResults[permissions.photoLibrary] === RESULTS.GRANTED;
      } else {
        results.storage = 
          requestResults[permissions.storage] === RESULTS.GRANTED &&
          requestResults[permissions.writeStorage] === RESULTS.GRANTED;
      }

      return results;
    } catch (error) {
      console.error('Error requesting permissions:', error);
      return results;
    }
  }

  // Request camera permission specifically
  async requestCameraPermission(): Promise<boolean> {
    const permissions = this.getPermissions();
    
    try {
      const result = await request(permissions.camera);
      return result === RESULTS.GRANTED;
    } catch (error) {
      console.error('Error requesting camera permission:', error);
      return false;
    }
  }

  // Request storage permission specifically
  async requestStoragePermission(): Promise<boolean> {
    const permissions = this.getPermissions();
    
    try {
      if (Platform.OS === 'ios') {
        const result = await request(permissions.photoLibrary);
        return result === RESULTS.GRANTED;
      } else {
        const results = await requestMultiple([
          permissions.storage,
          permissions.writeStorage,
        ]);
        return (
          results[permissions.storage] === RESULTS.GRANTED &&
          results[permissions.writeStorage] === RESULTS.GRANTED
        );
      }
    } catch (error) {
      console.error('Error requesting storage permission:', error);
      return false;
    }
  }

  // Show permission denied alert
  showPermissionDeniedAlert(permissionType: string): void {
    Alert.alert(
      'Permission Required',
      `${permissionType} permission is required to use this feature. Please enable it in settings.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Open Settings',
          onPress: () => openSettings(),
        },
      ]
    );
  }

  // Check if permission is permanently denied
  async isPermissionPermanentlyDenied(permission: any): Promise<boolean> {
    try {
      const result = await check(permission);
      return result === RESULTS.BLOCKED;
    } catch (error) {
      console.error('Error checking permission status:', error);
      return false;
    }
  }

  // Handle permission result
  handlePermissionResult(
    result: string,
    permissionType: string,
    onGranted: () => void,
    onDenied?: () => void
  ): void {
    switch (result) {
      case RESULTS.GRANTED:
        onGranted();
        break;
      case RESULTS.DENIED:
        this.showPermissionDeniedAlert(permissionType);
        if (onDenied) onDenied();
        break;
      case RESULTS.BLOCKED:
        this.showPermissionDeniedAlert(permissionType);
        if (onDenied) onDenied();
        break;
      case RESULTS.UNAVAILABLE:
        Alert.alert(
          'Feature Unavailable',
          `${permissionType} is not available on this device.`
        );
        if (onDenied) onDenied();
        break;
      default:
        if (onDenied) onDenied();
        break;
    }
  }
}

export const permissionService = new PermissionService();
export default permissionService;