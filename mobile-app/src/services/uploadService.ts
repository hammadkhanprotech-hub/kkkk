import axios, { AxiosProgressEvent } from 'axios';
import CryptoJS from 'crypto-js';
import RNFS from 'react-native-fs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import BackgroundJob from 'react-native-background-job';
import {
  UploadProgress,
  UploadResult,
  FileInfo,
  InitiateUploadResponse,
  ChunkUploadResponse,
  FinalizeUploadResponse,
  UploadStatusResponse
} from '../types';

const API_BASE_URL = 'https://work-1-jzsbnokkfqepnqnu.prod-runtime.all-hands.dev/api/upload';
const CHUNK_SIZE = 1024 * 1024; // 1MB
const MAX_CONCURRENT_UPLOADS = 3;
const MAX_RETRIES = 3;

class MobileUploadService {
  private activeUploads = new Map<string, UploadProgress>();
  private uploadQueue: FileInfo[] = [];
  private concurrentUploads = 0;

  // Calculate MD5 hash for file
  private async calculateMD5(filePath: string): Promise<string> {
    try {
      const fileData = await RNFS.readFile(filePath, 'base64');
      return CryptoJS.MD5(CryptoJS.enc.Base64.parse(fileData)).toString();
    } catch (error) {
      console.error('Error calculating MD5:', error);
      throw new Error('Failed to calculate file hash');
    }
  }

  // Read file chunk
  private async readFileChunk(filePath: string, start: number, end: number): Promise<string> {
    try {
      const chunk = await RNFS.read(filePath, end - start, start, 'base64');
      return chunk;
    } catch (error) {
      console.error('Error reading file chunk:', error);
      throw new Error('Failed to read file chunk');
    }
  }

  // Initiate upload
  private async initiateUpload(file: FileInfo): Promise<InitiateUploadResponse> {
    const md5Hash = await this.calculateMD5(file.uri);
    
    const response = await axios.post(`${API_BASE_URL}/initiate`, {
      filename: file.name,
      fileSize: file.size,
      mimeType: file.type,
      md5Hash
    });

    return response.data;
  }

  // Upload single chunk
  private async uploadChunk(
    uploadId: string,
    chunkIndex: number,
    chunkData: string,
    onProgress?: (progress: number) => void
  ): Promise<ChunkUploadResponse> {
    const formData = new FormData();
    formData.append('uploadId', uploadId);
    formData.append('chunkIndex', chunkIndex.toString());
    formData.append('chunk', chunkData);

    const response = await axios.post(`${API_BASE_URL}/chunk`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent: AxiosProgressEvent) => {
        if (onProgress && progressEvent.total) {
          const progress = (progressEvent.loaded / progressEvent.total) * 100;
          onProgress(progress);
        }
      },
    });

    return response.data;
  }

  // Finalize upload
  private async finalizeUpload(uploadId: string): Promise<FinalizeUploadResponse> {
    const response = await axios.post(`${API_BASE_URL}/finalize`, {
      uploadId
    });

    return response.data;
  }

  // Get upload status
  private async getUploadStatus(uploadId: string): Promise<UploadStatusResponse> {
    const response = await axios.get(`${API_BASE_URL}/status/${uploadId}`);
    return response.data;
  }

  // Cancel upload
  async cancelUpload(uploadId: string): Promise<void> {
    try {
      await axios.delete(`${API_BASE_URL}/cancel/${uploadId}`);
      this.activeUploads.delete(uploadId);
      this.concurrentUploads--;
      this.processQueue();
    } catch (error) {
      console.error('Error cancelling upload:', error);
      throw error;
    }
  }

  // Pause upload
  async pauseUpload(uploadId: string): Promise<void> {
    const upload = this.activeUploads.get(uploadId);
    if (upload) {
      upload.status = 'paused';
      this.activeUploads.set(uploadId, upload);
      this.concurrentUploads--;
      this.processQueue();
    }
  }

  // Resume upload
  async resumeUpload(uploadId: string): Promise<void> {
    const upload = this.activeUploads.get(uploadId);
    if (upload && upload.status === 'paused') {
      upload.status = 'pending';
      this.activeUploads.set(uploadId, upload);
      this.processQueue();
    }
  }

  // Upload file with chunking and retry logic
  async uploadFile(
    file: FileInfo,
    onProgress?: (progress: UploadProgress) => void,
    onComplete?: (result: UploadResult) => void,
    onError?: (error: string) => void
  ): Promise<void> {
    try {
      // Check if file exists
      const fileExists = await RNFS.exists(file.uri);
      if (!fileExists) {
        throw new Error('File not found');
      }

      // Initiate upload
      const initResponse = await this.initiateUpload(file);
      const { uploadId, chunkSize, totalChunks, existingChunks = [] } = initResponse;

      // Create upload progress object
      const uploadProgress: UploadProgress = {
        uploadId,
        filename: file.name,
        progress: 0,
        uploadedChunks: existingChunks.length,
        totalChunks,
        status: 'pending',
        retryCount: 0
      };

      this.activeUploads.set(uploadId, uploadProgress);

      // Add to queue if we're at max concurrent uploads
      if (this.concurrentUploads >= MAX_CONCURRENT_UPLOADS) {
        this.uploadQueue.push(file);
        return;
      }

      this.concurrentUploads++;
      await this.processUpload(file, uploadProgress, onProgress, onComplete, onError);

    } catch (error: any) {
      if (onError) {
        onError(error.message || 'Upload failed');
      }
    }
  }

  // Process individual upload
  private async processUpload(
    file: FileInfo,
    uploadProgress: UploadProgress,
    onProgress?: (progress: UploadProgress) => void,
    onComplete?: (result: UploadResult) => void,
    onError?: (error: string) => void
  ): Promise<void> {
    const { uploadId, totalChunks } = uploadProgress;

    try {
      uploadProgress.status = 'uploading';
      this.activeUploads.set(uploadId, uploadProgress);

      // Get existing chunks
      const statusResponse = await this.getUploadStatus(uploadId);
      const existingChunks = new Set(statusResponse.uploadedChunks);

      // Upload chunks
      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
        // Check if upload is paused or cancelled
        const currentUpload = this.activeUploads.get(uploadId);
        if (!currentUpload || currentUpload.status === 'paused' || currentUpload.status === 'cancelled') {
          return;
        }

        // Skip if chunk already uploaded
        if (existingChunks.has(chunkIndex)) {
          uploadProgress.uploadedChunks++;
          uploadProgress.progress = (uploadProgress.uploadedChunks / totalChunks) * 100;
          this.activeUploads.set(uploadId, uploadProgress);
          if (onProgress) onProgress(uploadProgress);
          continue;
        }

        // Read and upload chunk with retry logic
        let retryCount = 0;
        let chunkUploaded = false;

        while (retryCount < MAX_RETRIES && !chunkUploaded) {
          try {
            const start = chunkIndex * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, file.size);
            const chunkData = await this.readFileChunk(file.uri, start, end);

            await this.uploadChunk(uploadId, chunkIndex, chunkData);
            chunkUploaded = true;

            uploadProgress.uploadedChunks++;
            uploadProgress.progress = (uploadProgress.uploadedChunks / totalChunks) * 100;
            this.activeUploads.set(uploadId, uploadProgress);

            if (onProgress) onProgress(uploadProgress);

          } catch (error) {
            retryCount++;
            if (retryCount < MAX_RETRIES) {
              // Exponential backoff
              const delay = Math.pow(2, retryCount) * 1000;
              await new Promise(resolve => setTimeout(resolve, delay));
            } else {
              throw error;
            }
          }
        }

        if (!chunkUploaded) {
          throw new Error(`Failed to upload chunk ${chunkIndex} after ${MAX_RETRIES} retries`);
        }
      }

      // Finalize upload
      const finalizeResponse = await this.finalizeUpload(uploadId);

      uploadProgress.status = 'completed';
      uploadProgress.progress = 100;
      this.activeUploads.set(uploadId, uploadProgress);

      if (onComplete) {
        onComplete({
          success: true,
          filename: finalizeResponse.filename,
          filePath: finalizeResponse.filePath,
          isDuplicate: finalizeResponse.isDuplicate
        });
      }

      // Save to history
      await this.saveUploadHistory({
        filename: finalizeResponse.filename,
        status: 'completed',
        timestamp: Date.now(),
        filePath: finalizeResponse.filePath
      });

    } catch (error: any) {
      uploadProgress.status = 'error';
      uploadProgress.error = error.message;
      this.activeUploads.set(uploadId, uploadProgress);

      if (onError) {
        onError(error.message || 'Upload failed');
      }

      // Save error to history
      await this.saveUploadHistory({
        filename: file.name,
        status: 'error',
        timestamp: Date.now(),
        error: error.message
      });

    } finally {
      this.concurrentUploads--;
      this.activeUploads.delete(uploadId);
      this.processQueue();
    }
  }

  // Process upload queue
  private async processQueue(): Promise<void> {
    if (this.uploadQueue.length > 0 && this.concurrentUploads < MAX_CONCURRENT_UPLOADS) {
      const file = this.uploadQueue.shift();
      if (file) {
        this.uploadFile(file);
      }
    }
  }

  // Get active uploads
  getActiveUploads(): UploadProgress[] {
    return Array.from(this.activeUploads.values());
  }

  // Background upload support
  startBackgroundUpload(): void {
    BackgroundJob.start({
      jobKey: 'mediaUpload',
      period: 15000, // Check every 15 seconds
    });
  }

  stopBackgroundUpload(): void {
    BackgroundJob.stop({
      jobKey: 'mediaUpload',
    });
  }

  // AsyncStorage methods for upload history
  async saveUploadHistory(upload: any): Promise<void> {
    try {
      const history = await this.getUploadHistory();
      history.unshift({
        ...upload,
        timestamp: Date.now()
      });
      
      // Keep only last 50 uploads
      const trimmedHistory = history.slice(0, 50);
      await AsyncStorage.setItem('uploadHistory', JSON.stringify(trimmedHistory));
    } catch (error) {
      console.error('Error saving upload history:', error);
    }
  }

  async getUploadHistory(): Promise<any[]> {
    try {
      const history = await AsyncStorage.getItem('uploadHistory');
      return history ? JSON.parse(history) : [];
    } catch (error) {
      console.error('Error getting upload history:', error);
      return [];
    }
  }

  async clearUploadHistory(): Promise<void> {
    try {
      await AsyncStorage.removeItem('uploadHistory');
    } catch (error) {
      console.error('Error clearing upload history:', error);
    }
  }

  // Resume incomplete uploads on app start
  async resumeIncompleteUploads(): Promise<void> {
    try {
      const incompleteUploads = await AsyncStorage.getItem('incompleteUploads');
      if (incompleteUploads) {
        const uploads = JSON.parse(incompleteUploads);
        for (const upload of uploads) {
          // Resume upload logic here
          this.resumeUpload(upload.uploadId);
        }
      }
    } catch (error) {
      console.error('Error resuming incomplete uploads:', error);
    }
  }
}

export const uploadService = new MobileUploadService();
export default uploadService;