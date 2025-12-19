import axios, { AxiosProgressEvent } from 'axios';
import CryptoJS from 'crypto-js';

const API_BASE_URL = 'https://work-1-jzsbnokkfqepnqnu.prod-runtime.all-hands.dev/api/upload';
const CHUNK_SIZE = 1024 * 1024; // 1MB
const MAX_CONCURRENT_UPLOADS = 3;
const MAX_RETRIES = 3;

export interface FileUploadInfo {
  file: File;
  filename: string;
  fileSize: number;
  fileType: string;
  md5Hash?: string;
}

export interface UploadSession {
  uploadId: string;
  totalChunks: number;
  chunkSize: number;
  isDuplicate: boolean;
  existingFile?: string;
}

export interface UploadProgress {
  uploadId: string;
  filename: string;
  progress: number;
  status: 'pending' | 'uploading' | 'paused' | 'completed' | 'error' | 'cancelled';
  error?: string;
  uploadedChunks: number;
  totalChunks: number;
  speed?: number;
  timeRemaining?: number;
}

export interface ChunkUploadResult {
  success: boolean;
  chunkIndex: number;
  progress: number;
  isComplete: boolean;
  message?: string;
}

class UploadService {
  private activeUploads = new Map<string, UploadProgress>();
  private uploadQueues = new Map<string, number[]>();
  private concurrentUploads = new Map<string, Set<number>>();
  private retryCounters = new Map<string, Map<number, number>>();
  private abortControllers = new Map<string, Map<number, AbortController>>();
  private progressCallbacks = new Map<string, (progress: UploadProgress) => void>();

  async calculateMD5(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        if (e.target?.result) {
          const wordArray = CryptoJS.lib.WordArray.create(e.target.result as ArrayBuffer);
          const hash = CryptoJS.MD5(wordArray).toString();
          resolve(hash);
        } else {
          reject(new Error('Failed to read file'));
        }
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsArrayBuffer(file);
    });
  }

  async initiateUpload(fileInfo: FileUploadInfo): Promise<UploadSession> {
    try {
      const response = await axios.post(`${API_BASE_URL}/initiate`, {
        filename: fileInfo.filename,
        fileSize: fileInfo.fileSize,
        fileType: fileInfo.fileType,
        md5Hash: fileInfo.md5Hash
      });

      return response.data;
    } catch (error: any) {
      throw new Error(error.response?.data?.error || 'Failed to initiate upload');
    }
  }

  async uploadFile(
    file: File,
    onProgress: (progress: UploadProgress) => void,
    onComplete: (result: any) => void,
    onError: (error: string) => void
  ): Promise<void> {
    try {
      // Calculate MD5 hash
      const md5Hash = await this.calculateMD5(file);

      const fileInfo: FileUploadInfo = {
        file,
        filename: file.name,
        fileSize: file.size,
        fileType: file.type,
        md5Hash
      };

      // Initiate upload
      const session = await this.initiateUpload(fileInfo);

      if (session.isDuplicate && session.existingFile) {
        onComplete({
          success: true,
          filename: file.name,
          filePath: session.existingFile,
          isDuplicate: true
        });
        return;
      }

      // Initialize upload progress
      const uploadProgress: UploadProgress = {
        uploadId: session.uploadId,
        filename: file.name,
        progress: 0,
        status: 'pending',
        uploadedChunks: 0,
        totalChunks: session.totalChunks
      };

      this.activeUploads.set(session.uploadId, uploadProgress);
      this.progressCallbacks.set(session.uploadId, onProgress);

      // Create chunk queue
      const chunkQueue = Array.from({ length: session.totalChunks }, (_, i) => i);
      this.uploadQueues.set(session.uploadId, chunkQueue);
      this.concurrentUploads.set(session.uploadId, new Set());
      this.retryCounters.set(session.uploadId, new Map());
      this.abortControllers.set(session.uploadId, new Map());

      // Start uploading chunks
      await this.processChunkQueue(session.uploadId, file, session);

      // Finalize upload
      const result = await this.finalizeUpload(session.uploadId);
      onComplete(result);

    } catch (error: any) {
      onError(error.message || 'Upload failed');
    }
  }

  private async processChunkQueue(uploadId: string, file: File, session: UploadSession): Promise<void> {
    const queue = this.uploadQueues.get(uploadId);
    const concurrent = this.concurrentUploads.get(uploadId);
    
    if (!queue || !concurrent) return;

    const uploadPromises: Promise<void>[] = [];

    while (queue.length > 0 || concurrent.size > 0) {
      // Start new uploads up to the concurrent limit
      while (queue.length > 0 && concurrent.size < MAX_CONCURRENT_UPLOADS) {
        const chunkIndex = queue.shift()!;
        concurrent.add(chunkIndex);

        const uploadPromise = this.uploadChunk(uploadId, file, chunkIndex, session.chunkSize)
          .then(() => {
            concurrent.delete(chunkIndex);
            this.updateProgress(uploadId);
          })
          .catch((error) => {
            concurrent.delete(chunkIndex);
            this.handleChunkError(uploadId, chunkIndex, error, queue);
          });

        uploadPromises.push(uploadPromise);
      }

      // Wait for at least one upload to complete
      if (concurrent.size > 0) {
        await Promise.race(uploadPromises.filter(p => p));
      }

      // Check if upload was cancelled
      const progress = this.activeUploads.get(uploadId);
      if (progress?.status === 'cancelled') {
        throw new Error('Upload cancelled');
      }
    }

    // Wait for all remaining uploads to complete
    await Promise.all(uploadPromises);
  }

  private async uploadChunk(
    uploadId: string,
    file: File,
    chunkIndex: number,
    chunkSize: number
  ): Promise<void> {
    const start = chunkIndex * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const chunk = file.slice(start, end);

    const formData = new FormData();
    formData.append('uploadId', uploadId);
    formData.append('chunkIndex', chunkIndex.toString());
    formData.append('chunk', chunk);

    const abortController = new AbortController();
    const abortControllers = this.abortControllers.get(uploadId);
    if (abortControllers) {
      abortControllers.set(chunkIndex, abortController);
    }

    try {
      const response = await axios.post(`${API_BASE_URL}/chunk`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        },
        signal: abortController.signal,
        onUploadProgress: (progressEvent: AxiosProgressEvent) => {
          // Individual chunk progress can be tracked here if needed
        }
      });

      if (!response.data.success) {
        throw new Error(response.data.message || 'Chunk upload failed');
      }

      // Remove abort controller
      if (abortControllers) {
        abortControllers.delete(chunkIndex);
      }

    } catch (error: any) {
      if (axios.isCancel(error)) {
        throw new Error('Upload cancelled');
      }
      throw error;
    }
  }

  private handleChunkError(uploadId: string, chunkIndex: number, error: any, queue: number[]): void {
    const retryCounters = this.retryCounters.get(uploadId);
    if (!retryCounters) return;

    const retryCount = retryCounters.get(chunkIndex) || 0;
    
    if (retryCount < MAX_RETRIES) {
      // Retry with exponential backoff
      const delay = Math.pow(2, retryCount) * 1000;
      setTimeout(() => {
        queue.unshift(chunkIndex); // Add back to front of queue
        retryCounters.set(chunkIndex, retryCount + 1);
      }, delay);
    } else {
      // Max retries reached, fail the upload
      const progress = this.activeUploads.get(uploadId);
      if (progress) {
        progress.status = 'error';
        progress.error = `Failed to upload chunk ${chunkIndex} after ${MAX_RETRIES} retries`;
        this.notifyProgress(uploadId);
      }
      throw error;
    }
  }

  private updateProgress(uploadId: string): void {
    const progress = this.activeUploads.get(uploadId);
    const queue = this.uploadQueues.get(uploadId);
    
    if (!progress || !queue) return;

    const uploadedChunks = progress.totalChunks - queue.length;
    progress.uploadedChunks = uploadedChunks;
    progress.progress = (uploadedChunks / progress.totalChunks) * 100;
    progress.status = progress.progress === 100 ? 'completed' : 'uploading';

    this.notifyProgress(uploadId);
  }

  private notifyProgress(uploadId: string): void {
    const progress = this.activeUploads.get(uploadId);
    const callback = this.progressCallbacks.get(uploadId);
    
    if (progress && callback) {
      callback({ ...progress });
    }
  }

  private async finalizeUpload(uploadId: string): Promise<any> {
    try {
      const response = await axios.post(`${API_BASE_URL}/finalize`, {
        uploadId
      });

      if (!response.data.success) {
        throw new Error(response.data.message || 'Failed to finalize upload');
      }

      return response.data;
    } catch (error: any) {
      throw new Error(error.response?.data?.error || 'Failed to finalize upload');
    }
  }

  async pauseUpload(uploadId: string): Promise<void> {
    const progress = this.activeUploads.get(uploadId);
    if (progress) {
      progress.status = 'paused';
      
      // Cancel all active chunk uploads
      const abortControllers = this.abortControllers.get(uploadId);
      if (abortControllers) {
        abortControllers.forEach(controller => controller.abort());
        abortControllers.clear();
      }

      this.notifyProgress(uploadId);
    }
  }

  async resumeUpload(uploadId: string): Promise<void> {
    const progress = this.activeUploads.get(uploadId);
    if (progress && progress.status === 'paused') {
      progress.status = 'uploading';
      this.notifyProgress(uploadId);
      
      // Resume processing would need to be implemented
      // This is a simplified version
    }
  }

  async cancelUpload(uploadId: string): Promise<void> {
    const progress = this.activeUploads.get(uploadId);
    if (progress) {
      progress.status = 'cancelled';
      
      // Cancel all active chunk uploads
      const abortControllers = this.abortControllers.get(uploadId);
      if (abortControllers) {
        abortControllers.forEach(controller => controller.abort());
      }

      // Clean up
      this.activeUploads.delete(uploadId);
      this.uploadQueues.delete(uploadId);
      this.concurrentUploads.delete(uploadId);
      this.retryCounters.delete(uploadId);
      this.abortControllers.delete(uploadId);
      this.progressCallbacks.delete(uploadId);

      // Notify server
      try {
        await axios.delete(`${API_BASE_URL}/cancel/${uploadId}`);
      } catch (error) {
        console.warn('Failed to notify server of cancellation:', error);
      }
    }
  }

  async getUploadStatus(uploadId: string): Promise<any> {
    try {
      const response = await axios.get(`${API_BASE_URL}/status/${uploadId}`);
      return response.data;
    } catch (error: any) {
      throw new Error(error.response?.data?.error || 'Failed to get upload status');
    }
  }

  getActiveUploads(): UploadProgress[] {
    return Array.from(this.activeUploads.values());
  }

  // Local storage methods for upload history
  saveUploadHistory(upload: any): void {
    const history = this.getUploadHistory();
    history.unshift({
      ...upload,
      timestamp: Date.now()
    });
    
    // Keep only last 50 uploads
    const trimmedHistory = history.slice(0, 50);
    localStorage.setItem('uploadHistory', JSON.stringify(trimmedHistory));
  }

  getUploadHistory(): any[] {
    try {
      const history = localStorage.getItem('uploadHistory');
      return history ? JSON.parse(history) : [];
    } catch (error) {
      return [];
    }
  }

  clearUploadHistory(): void {
    localStorage.removeItem('uploadHistory');
  }
}

export const uploadService = new UploadService();