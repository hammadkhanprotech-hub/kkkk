import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Alert,
  RefreshControl,
  SafeAreaView,
  StatusBar,
} from 'react-native';
import CameraCapture from '../components/CameraCapture';
import FilePicker from '../components/FilePicker';
import FilePreview from '../components/FilePreview';
import UploadProgress from '../components/UploadProgress';
import { FileInfo, UploadProgress as UploadProgressType } from '../types';
import uploadService from '../services/uploadService';
import permissionService from '../services/permissionService';

const UploadScreen: React.FC = () => {
  const [selectedFiles, setSelectedFiles] = useState<FileInfo[]>([]);
  const [activeUploads, setActiveUploads] = useState<UploadProgressType[]>([]);
  const [uploadHistory, setUploadHistory] = useState<any[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    initializeScreen();
  }, []);

  const initializeScreen = async () => {
    // Check and request permissions
    const permissions = await permissionService.checkPermissions();
    if (!permissions.camera || !permissions.storage) {
      await permissionService.requestPermissions();
    }

    // Load upload history
    loadUploadHistory();

    // Resume incomplete uploads
    await uploadService.resumeIncompleteUploads();

    // Start background upload service
    uploadService.startBackgroundUpload();
  };

  const loadUploadHistory = async () => {
    try {
      const history = await uploadService.getUploadHistory();
      setUploadHistory(history);
    } catch (error) {
      console.error('Error loading upload history:', error);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadUploadHistory();
    setActiveUploads(uploadService.getActiveUploads());
    setRefreshing(false);
  }, []);

  const handleFilesSelected = useCallback((files: FileInfo[]) => {
    // Validate file count
    const totalFiles = selectedFiles.length + files.length;
    if (totalFiles > 10) {
      Alert.alert(
        'Too Many Files',
        `You can only select up to 10 files at once. Currently selected: ${selectedFiles.length}`
      );
      return;
    }

    // Validate file sizes and types
    const validFiles: FileInfo[] = [];
    const maxSize = 100 * 1024 * 1024; // 100MB

    for (const file of files) {
      if (file.size > maxSize) {
        Alert.alert(
          'File Too Large',
          `${file.name} is larger than 100MB and will be skipped.`
        );
        continue;
      }

      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
        Alert.alert(
          'Invalid File Type',
          `${file.name} is not a supported media file and will be skipped.`
        );
        continue;
      }

      validFiles.push(file);
    }

    if (validFiles.length > 0) {
      setSelectedFiles(prev => [...prev, ...validFiles]);
    }
  }, [selectedFiles]);

  const handleFileRemove = useCallback((index: number) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index));
  }, []);

  const handleStartUpload = useCallback(async () => {
    if (selectedFiles.length === 0) {
      Alert.alert('No Files', 'Please select files to upload');
      return;
    }

    setIsUploading(true);

    for (const file of selectedFiles) {
      try {
        await uploadService.uploadFile(
          file,
          (progress) => {
            setActiveUploads(prev => {
              const index = prev.findIndex(u => u.uploadId === progress.uploadId);
              if (index >= 0) {
                const updated = [...prev];
                updated[index] = progress;
                return updated;
              } else {
                return [...prev, progress];
              }
            });
          },
          (result) => {
            if (result.isDuplicate) {
              Alert.alert('Duplicate File', `${result.filename} already exists and was skipped`);
            } else {
              Alert.alert('Upload Complete', `${result.filename} uploaded successfully`);
            }
            
            // Reload history
            loadUploadHistory();
            
            // Remove from active uploads
            setActiveUploads(prev => prev.filter(u => u.filename !== result.filename));
          },
          (error) => {
            Alert.alert('Upload Failed', `Failed to upload ${file.name}: ${error}`);
            
            // Update upload status to error
            setActiveUploads(prev => 
              prev.map(u => 
                u.filename === file.name 
                  ? { ...u, status: 'error' as const, error }
                  : u
              )
            );
          }
        );
      } catch (error: any) {
        Alert.alert('Upload Error', `Failed to start upload for ${file.name}: ${error.message}`);
      }
    }

    // Clear selected files after starting uploads
    setSelectedFiles([]);
    setIsUploading(false);
  }, [selectedFiles]);

  const handlePauseUpload = useCallback(async (uploadId: string) => {
    try {
      await uploadService.pauseUpload(uploadId);
    } catch (error: any) {
      Alert.alert('Error', `Failed to pause upload: ${error.message}`);
    }
  }, []);

  const handleResumeUpload = useCallback(async (uploadId: string) => {
    try {
      await uploadService.resumeUpload(uploadId);
    } catch (error: any) {
      Alert.alert('Error', `Failed to resume upload: ${error.message}`);
    }
  }, []);

  const handleCancelUpload = useCallback(async (uploadId: string) => {
    try {
      await uploadService.cancelUpload(uploadId);
      setActiveUploads(prev => prev.filter(u => u.uploadId !== uploadId));
    } catch (error: any) {
      Alert.alert('Error', `Failed to cancel upload: ${error.message}`);
    }
  }, []);

  const handleClearHistory = useCallback(async () => {
    Alert.alert(
      'Clear History',
      'Are you sure you want to clear the upload history?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await uploadService.clearUploadHistory();
            setUploadHistory([]);
          },
        },
      ]
    );
  }, []);

  const formatTimestamp = (timestamp: number): string => {
    return new Date(timestamp).toLocaleString();
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#667eea" />
      
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Media Upload</Text>
        <Text style={styles.headerSubtitle}>Upload images and videos</Text>
      </View>

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* File Selection */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Select Files</Text>
          
          <CameraCapture
            onFilesSelected={handleFilesSelected}
            disabled={isUploading}
          />
          
          <FilePicker
            onFilesSelected={handleFilesSelected}
            disabled={isUploading}
          />
        </View>

        {/* Selected Files */}
        {selectedFiles.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Selected Files ({selectedFiles.length})
              </Text>
              <Text
                style={styles.uploadButton}
                onPress={handleStartUpload}
                disabled={isUploading}
              >
                {isUploading ? 'Starting...' : 'Upload All'}
              </Text>
            </View>
            
            <View style={styles.fileGrid}>
              {selectedFiles.map((file, index) => (
                <FilePreview
                  key={`${file.name}-${index}`}
                  file={file}
                  onRemove={() => handleFileRemove(index)}
                />
              ))}
            </View>
          </View>
        )}

        {/* Active Uploads */}
        {activeUploads.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              Active Uploads ({activeUploads.length})
            </Text>
            
            {activeUploads.map(upload => (
              <UploadProgress
                key={upload.uploadId}
                upload={upload}
                onPause={handlePauseUpload}
                onResume={handleResumeUpload}
                onCancel={handleCancelUpload}
              />
            ))}
          </View>
        )}

        {/* Upload History */}
        {uploadHistory.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Upload History ({uploadHistory.length})
              </Text>
              <Text style={styles.clearButton} onPress={handleClearHistory}>
                Clear
              </Text>
            </View>
            
            {uploadHistory.slice(0, 10).map((item, index) => (
              <View key={index} style={styles.historyItem}>
                <View style={styles.historyInfo}>
                  <Text style={styles.historyFilename}>{item.filename}</Text>
                  <Text style={styles.historyTimestamp}>
                    {formatTimestamp(item.timestamp)}
                  </Text>
                </View>
                <View style={[
                  styles.historyStatus,
                  { backgroundColor: item.status === 'completed' ? '#ecfdf5' : '#fef2f2' }
                ]}>
                  <Text style={[
                    styles.historyStatusText,
                    { color: item.status === 'completed' ? '#065f46' : '#991b1b' }
                  ]}>
                    {item.status}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    backgroundColor: '#667eea',
    paddingHorizontal: 20,
    paddingVertical: 20,
    paddingTop: 40,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 4,
  },
  headerSubtitle: {
    fontSize: 16,
    color: 'rgba(255, 255, 255, 0.9)',
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
  },
  section: {
    marginVertical: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#111827',
  },
  uploadButton: {
    backgroundColor: '#3b82f6',
    color: '#fff',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    overflow: 'hidden',
  },
  clearButton: {
    color: '#ef4444',
    fontSize: 14,
    fontWeight: '500',
  },
  fileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  historyItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  historyInfo: {
    flex: 1,
  },
  historyFilename: {
    fontSize: 14,
    fontWeight: '500',
    color: '#111827',
    marginBottom: 2,
  },
  historyTimestamp: {
    fontSize: 12,
    color: '#6b7280',
  },
  historyStatus: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  historyStatusText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
});

export default UploadScreen;