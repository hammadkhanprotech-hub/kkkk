import React, { useEffect } from 'react';
import {
  StatusBar,
  Platform,
  Alert,
} from 'react-native';
import UploadScreen from './screens/UploadScreen';
import permissionService from './services/permissionService';
import uploadService from './services/uploadService';

const App: React.FC = () => {
  useEffect(() => {
    initializeApp();
    
    // Cleanup on unmount
    return () => {
      uploadService.stopBackgroundUpload();
    };
  }, []);

  const initializeApp = async () => {
    try {
      // Check initial permissions
      const permissions = await permissionService.checkPermissions();
      
      if (!permissions.camera || !permissions.storage) {
        // Show permission request dialog
        Alert.alert(
          'Permissions Required',
          'This app needs camera and storage permissions to function properly.',
          [
            {
              text: 'Grant Permissions',
              onPress: async () => {
                await permissionService.requestPermissions();
              },
            },
            {
              text: 'Later',
              style: 'cancel',
            },
          ]
        );
      }

      // Resume any incomplete uploads
      await uploadService.resumeIncompleteUploads();
      
    } catch (error) {
      console.error('Error initializing app:', error);
    }
  };

  return (
    <>
      <StatusBar
        barStyle={Platform.OS === 'ios' ? 'light-content' : 'light-content'}
        backgroundColor="#667eea"
        translucent={false}
      />
      <UploadScreen />
    </>
  );
};

export default App;