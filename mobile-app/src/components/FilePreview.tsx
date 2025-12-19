import React from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  Dimensions,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { FileInfo } from '../types';

interface FilePreviewProps {
  file: FileInfo;
  onRemove?: () => void;
  showRemoveButton?: boolean;
}

const { width } = Dimensions.get('window');
const PREVIEW_SIZE = (width - 60) / 3; // 3 items per row with margins

const FilePreview: React.FC<FilePreviewProps> = ({
  file,
  onRemove,
  showRemoveButton = true,
}) => {
  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getFileIcon = (): string => {
    if (file.type.startsWith('image/')) {
      return 'image';
    } else if (file.type.startsWith('video/')) {
      return 'videocam';
    } else if (file.type.startsWith('audio/')) {
      return 'audiotrack';
    } else {
      return 'insert-drive-file';
    }
  };

  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/');

  return (
    <View style={styles.container}>
      <View style={styles.preview}>
        {isImage ? (
          <Image source={{ uri: file.uri }} style={styles.image} />
        ) : (
          <View style={styles.iconContainer}>
            <Icon name={getFileIcon()} size={40} color="#6b7280" />
            {isVideo && (
              <View style={styles.playIcon}>
                <Icon name="play-circle-filled" size={24} color="#fff" />
              </View>
            )}
          </View>
        )}
        
        {showRemoveButton && onRemove && (
          <TouchableOpacity style={styles.removeButton} onPress={onRemove}>
            <Icon name="close" size={16} color="#fff" />
          </TouchableOpacity>
        )}
      </View>
      
      <View style={styles.info}>
        <Text style={styles.filename} numberOfLines={2}>
          {file.name}
        </Text>
        <Text style={styles.filesize}>
          {formatFileSize(file.size)}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: PREVIEW_SIZE,
    marginBottom: 15,
  },
  preview: {
    width: PREVIEW_SIZE,
    height: PREVIEW_SIZE,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#f3f4f6',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  iconContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  playIcon: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderRadius: 12,
  },
  removeButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  info: {
    marginTop: 8,
    paddingHorizontal: 4,
  },
  filename: {
    fontSize: 12,
    fontWeight: '500',
    color: '#111827',
    lineHeight: 16,
  },
  filesize: {
    fontSize: 10,
    color: '#6b7280',
    marginTop: 2,
  },
});

export default FilePreview;