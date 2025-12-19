import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Modal,
  Dimensions,
} from 'react-native';
import {
  launchCamera,
  launchImageLibrary,
  ImagePickerResponse,
  MediaType,
} from 'react-native-image-picker';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { FileInfo, CameraOptions } from '../types';
import permissionService from '../services/permissionService';

interface CameraCaptureProps {
  onFilesSelected: (files: FileInfo[]) => void;
  mediaType?: MediaType;
  maxFiles?: number;
  disabled?: boolean;
}

const { width } = Dimensions.get('window');

const CameraCapture: React.FC<CameraCaptureProps> = ({
  onFilesSelected,
  mediaType = 'mixed',
  maxFiles = 10,
  disabled = false,
}) => {
  const [modalVisible, setModalVisible] = useState(false);

  const cameraOptions: CameraOptions = {
    mediaType,
    quality: 0.8,
    maxWidth: 1920,
    maxHeight: 1080,
    includeBase64: false,
  };

  const handleCameraLaunch = async () => {
    setModalVisible(false);

    // Check camera permission
    const hasPermission = await permissionService.requestCameraPermission();
    if (!hasPermission) {
      permissionService.showPermissionDeniedAlert('Camera');
      return;
    }

    launchCamera(cameraOptions, handleImagePickerResponse);
  };

  const handleGalleryLaunch = async () => {
    setModalVisible(false);

    // Check storage permission
    const hasPermission = await permissionService.requestStoragePermission();
    if (!hasPermission) {
      permissionService.showPermissionDeniedAlert('Storage');
      return;
    }

    launchImageLibrary(
      {
        ...cameraOptions,
        selectionLimit: maxFiles,
      },
      handleImagePickerResponse
    );
  };

  const handleImagePickerResponse = (response: ImagePickerResponse) => {
    if (response.didCancel || response.errorMessage) {
      if (response.errorMessage) {
        Alert.alert('Error', response.errorMessage);
      }
      return;
    }

    if (response.assets && response.assets.length > 0) {
      const files: FileInfo[] = response.assets
        .filter(asset => asset.uri && asset.fileName && asset.type && asset.fileSize)
        .map(asset => ({
          uri: asset.uri!,
          name: asset.fileName!,
          type: asset.type!,
          size: asset.fileSize!,
        }));

      if (files.length > 0) {
        onFilesSelected(files);
      }
    }
  };

  const getMediaTypeIcon = () => {
    switch (mediaType) {
      case 'photo':
        return 'photo-camera';
      case 'video':
        return 'videocam';
      default:
        return 'perm-media';
    }
  };

  const getMediaTypeText = () => {
    switch (mediaType) {
      case 'photo':
        return 'Capture Photo';
      case 'video':
        return 'Record Video';
      default:
        return 'Capture Media';
    }
  };

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={[styles.captureButton, disabled && styles.disabled]}
        onPress={() => setModalVisible(true)}
        disabled={disabled}
      >
        <Icon name={getMediaTypeIcon()} size={24} color="#fff" />
        <Text style={styles.captureButtonText}>{getMediaTypeText()}</Text>
      </TouchableOpacity>

      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Select Source</Text>
            
            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleCameraLaunch}
            >
              <Icon name="photo-camera" size={24} color="#3b82f6" />
              <Text style={styles.modalOptionText}>Camera</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalOption}
              onPress={handleGalleryLaunch}
            >
              <Icon name="photo-library" size={24} color="#3b82f6" />
              <Text style={styles.modalOptionText}>Gallery</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalCancel}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 10,
  },
  captureButton: {
    backgroundColor: '#3b82f6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  disabled: {
    backgroundColor: '#9ca3af',
    elevation: 0,
    shadowOpacity: 0,
  },
  captureButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 40,
    minHeight: 200,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 20,
    color: '#111827',
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 10,
    backgroundColor: '#f9fafb',
  },
  modalOptionText: {
    fontSize: 16,
    marginLeft: 15,
    color: '#374151',
    fontWeight: '500',
  },
  modalCancel: {
    alignItems: 'center',
    paddingVertical: 15,
    marginTop: 10,
  },
  modalCancelText: {
    fontSize: 16,
    color: '#6b7280',
    fontWeight: '500',
  },
});

export default CameraCapture;