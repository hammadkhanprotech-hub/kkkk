import axios from 'axios';
import CryptoJS from 'crypto-js';
import { uploadService } from '../uploadService';

// Mock axios
jest.mock('axios');
const mockedAxios = axios as jest.Mocked<typeof axios>;

// Mock CryptoJS
jest.mock('crypto-js', () => ({
  MD5: jest.fn(() => ({
    toString: jest.fn(() => 'mocked-md5-hash')
  }))
}));

// Mock FileReader
global.FileReader = class {
  result: string | ArrayBuffer | null = null;
  onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
  onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => any) | null = null;
  
  readAsArrayBuffer(file: Blob): void {
    setTimeout(() => {
      this.result = new ArrayBuffer(8);
      if (this.onload) {
        this.onload({} as ProgressEvent<FileReader>);
      }
    }, 0);
  }
} as any;

describe('UploadService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  describe('calculateMD5', () => {
    it('should calculate MD5 hash for a file', async () => {
      const file = new File(['test content'], 'test.txt', { type: 'text/plain' });
      
      const hash = await uploadService.calculateMD5(file);
      
      expect(hash).toBe('mocked-md5-hash');
      expect(CryptoJS.MD5).toHaveBeenCalled();
    });
  });

  describe('initiateUpload', () => {
    it('should initiate upload successfully', async () => {
      const mockResponse = {
        data: {
          uploadId: 'test-upload-id',
          chunkSize: 1048576,
          totalChunks: 5,
          existingChunks: []
        }
      };

      mockedAxios.post.mockResolvedValueOnce(mockResponse);

      const file = new File(['test content'], 'test.jpg', { type: 'image/jpeg' });
      const result = await uploadService['initiateUpload'](file);

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.post).toHaveBeenCalledWith(
        expect.stringContaining('/initiate'),
        expect.objectContaining({
          filename: 'test.jpg',
          fileSize: file.size,
          mimeType: 'image/jpeg',
          md5Hash: 'mocked-md5-hash'
        })
      );
    });

    it('should handle initiate upload error', async () => {
      mockedAxios.post.mockRejectedValueOnce(new Error('Network error'));

      const file = new File(['test content'], 'test.jpg', { type: 'image/jpeg' });

      await expect(uploadService['initiateUpload'](file)).rejects.toThrow('Network error');
    });
  });

  describe('uploadChunk', () => {
    it('should upload chunk successfully', async () => {
      const mockResponse = {
        data: {
          success: true,
          chunkIndex: 0
        }
      };

      mockedAxios.post.mockResolvedValueOnce(mockResponse);

      const result = await uploadService['uploadChunk'](
        'test-upload-id',
        0,
        new ArrayBuffer(8),
        jest.fn()
      );

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.post).toHaveBeenCalledWith(
        expect.stringContaining('/chunk'),
        expect.any(FormData),
        expect.objectContaining({
          headers: expect.objectContaining({
            'Content-Type': 'multipart/form-data'
          }),
          onUploadProgress: expect.any(Function)
        })
      );
    });

    it('should handle chunk upload error', async () => {
      mockedAxios.post.mockRejectedValueOnce(new Error('Upload failed'));

      await expect(
        uploadService['uploadChunk']('test-upload-id', 0, new ArrayBuffer(8))
      ).rejects.toThrow('Upload failed');
    });
  });

  describe('finalizeUpload', () => {
    it('should finalize upload successfully', async () => {
      const mockResponse = {
        data: {
          success: true,
          filename: 'test.jpg',
          filePath: '/uploads/test.jpg',
          isDuplicate: false
        }
      };

      mockedAxios.post.mockResolvedValueOnce(mockResponse);

      const result = await uploadService['finalizeUpload']('test-upload-id');

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.post).toHaveBeenCalledWith(
        expect.stringContaining('/finalize'),
        { uploadId: 'test-upload-id' }
      );
    });
  });

  describe('getUploadStatus', () => {
    it('should get upload status successfully', async () => {
      const mockResponse = {
        data: {
          uploadId: 'test-upload-id',
          status: 'in_progress',
          uploadedChunks: [0, 1],
          totalChunks: 5
        }
      };

      mockedAxios.get.mockResolvedValueOnce(mockResponse);

      const result = await uploadService['getUploadStatus']('test-upload-id');

      expect(result).toEqual(mockResponse.data);
      expect(mockedAxios.get).toHaveBeenCalledWith(
        expect.stringContaining('/status/test-upload-id')
      );
    });
  });

  describe('cancelUpload', () => {
    it('should cancel upload successfully', async () => {
      mockedAxios.delete.mockResolvedValueOnce({ data: { success: true } });

      await uploadService.cancelUpload('test-upload-id');

      expect(mockedAxios.delete).toHaveBeenCalledWith(
        expect.stringContaining('/cancel/test-upload-id')
      );
    });
  });

  describe('pauseUpload', () => {
    it('should pause upload', async () => {
      // Set up an active upload
      uploadService['activeUploads'].set('test-upload-id', {
        uploadId: 'test-upload-id',
        filename: 'test.jpg',
        progress: 50,
        uploadedChunks: 2,
        totalChunks: 5,
        status: 'uploading'
      });

      await uploadService.pauseUpload('test-upload-id');

      const upload = uploadService['activeUploads'].get('test-upload-id');
      expect(upload?.status).toBe('paused');
    });
  });

  describe('resumeUpload', () => {
    it('should resume upload', async () => {
      // Set up a paused upload
      uploadService['activeUploads'].set('test-upload-id', {
        uploadId: 'test-upload-id',
        filename: 'test.jpg',
        progress: 50,
        uploadedChunks: 2,
        totalChunks: 5,
        status: 'paused'
      });

      await uploadService.resumeUpload('test-upload-id');

      const upload = uploadService['activeUploads'].get('test-upload-id');
      expect(upload?.status).toBe('pending');
    });
  });

  describe('getActiveUploads', () => {
    it('should return active uploads', () => {
      const mockUpload = {
        uploadId: 'test-upload-id',
        filename: 'test.jpg',
        progress: 50,
        uploadedChunks: 2,
        totalChunks: 5,
        status: 'uploading' as const
      };

      uploadService['activeUploads'].set('test-upload-id', mockUpload);

      const activeUploads = uploadService.getActiveUploads();

      expect(activeUploads).toHaveLength(1);
      expect(activeUploads[0]).toEqual(mockUpload);
    });
  });

  describe('upload history', () => {
    it('should save upload history', () => {
      const uploadData = {
        filename: 'test.jpg',
        status: 'completed',
        filePath: '/uploads/test.jpg'
      };

      uploadService.saveUploadHistory(uploadData);

      const history = uploadService.getUploadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject(uploadData);
      expect(history[0]).toHaveProperty('timestamp');
    });

    it('should get upload history', () => {
      const uploadData = {
        filename: 'test.jpg',
        status: 'completed',
        timestamp: Date.now()
      };

      localStorage.setItem('uploadHistory', JSON.stringify([uploadData]));

      const history = uploadService.getUploadHistory();
      expect(history).toHaveLength(1);
      expect(history[0]).toEqual(uploadData);
    });

    it('should clear upload history', () => {
      localStorage.setItem('uploadHistory', JSON.stringify([{ filename: 'test.jpg' }]));

      uploadService.clearUploadHistory();

      const history = uploadService.getUploadHistory();
      expect(history).toHaveLength(0);
    });

    it('should limit history to 50 items', () => {
      // Create 60 items
      const items = Array.from({ length: 60 }, (_, i) => ({
        filename: `test${i}.jpg`,
        status: 'completed',
        timestamp: Date.now() + i
      }));

      // Save each item
      items.forEach(item => uploadService.saveUploadHistory(item));

      const history = uploadService.getUploadHistory();
      expect(history).toHaveLength(50);
      // Should keep the most recent items
      expect(history[0].filename).toBe('test59.jpg');
    });
  });

  describe('file validation', () => {
    it('should validate file type', () => {
      const validFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const invalidFile = new File(['content'], 'test.exe', { type: 'application/x-executable' });

      expect(() => uploadService['validateFile'](validFile)).not.toThrow();
      expect(() => uploadService['validateFile'](invalidFile)).toThrow('Invalid file type');
    });

    it('should validate file size', () => {
      const validFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      Object.defineProperty(validFile, 'size', { value: 50 * 1024 * 1024 }); // 50MB

      const invalidFile = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      Object.defineProperty(invalidFile, 'size', { value: 150 * 1024 * 1024 }); // 150MB

      expect(() => uploadService['validateFile'](validFile)).not.toThrow();
      expect(() => uploadService['validateFile'](invalidFile)).toThrow('File size exceeds maximum allowed size');
    });
  });

  describe('concurrent uploads', () => {
    it('should limit concurrent uploads', async () => {
      // Mock successful responses
      mockedAxios.post.mockResolvedValue({
        data: {
          uploadId: 'test-upload-id',
          chunkSize: 1048576,
          totalChunks: 1,
          existingChunks: []
        }
      });

      const files = Array.from({ length: 5 }, (_, i) => 
        new File(['content'], `test${i}.jpg`, { type: 'image/jpeg' })
      );

      // Start uploads
      const uploadPromises = files.map(file => 
        uploadService.uploadFile(file, jest.fn(), jest.fn(), jest.fn())
      );

      // Wait a bit for uploads to start
      await new Promise(resolve => setTimeout(resolve, 10));

      // Should have max 3 concurrent uploads
      expect(uploadService['concurrentUploads']).toBeLessThanOrEqual(3);

      // Wait for all uploads to complete
      await Promise.all(uploadPromises);
    });
  });

  describe('retry mechanism', () => {
    it('should retry failed chunk uploads', async () => {
      const mockInitiateResponse = {
        data: {
          uploadId: 'test-upload-id',
          chunkSize: 1048576,
          totalChunks: 1,
          existingChunks: []
        }
      };

      const mockStatusResponse = {
        data: {
          uploadId: 'test-upload-id',
          uploadedChunks: [],
          totalChunks: 1
        }
      };

      const mockFinalizeResponse = {
        data: {
          success: true,
          filename: 'test.jpg',
          filePath: '/uploads/test.jpg',
          isDuplicate: false
        }
      };

      // Mock initiate success
      mockedAxios.post.mockResolvedValueOnce(mockInitiateResponse);
      
      // Mock status check
      mockedAxios.get.mockResolvedValueOnce(mockStatusResponse);
      
      // Mock chunk upload failure then success
      mockedAxios.post
        .mockRejectedValueOnce(new Error('Network error'))
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({ data: { success: true, chunkIndex: 0 } });
      
      // Mock finalize success
      mockedAxios.post.mockResolvedValueOnce(mockFinalizeResponse);

      const file = new File(['content'], 'test.jpg', { type: 'image/jpeg' });
      const onProgress = jest.fn();
      const onComplete = jest.fn();
      const onError = jest.fn();

      await uploadService.uploadFile(file, onProgress, onComplete, onError);

      // Should have retried the chunk upload
      expect(mockedAxios.post).toHaveBeenCalledTimes(4); // initiate + 2 failed chunks + 1 successful chunk + finalize
      expect(onComplete).toHaveBeenCalledWith(mockFinalizeResponse.data);
      expect(onError).not.toHaveBeenCalled();
    });
  });
});