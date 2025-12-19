import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import FileDropzone from '../FileDropzone';

// Mock react-dropzone
jest.mock('react-dropzone', () => ({
  useDropzone: jest.fn()
}));

import { useDropzone } from 'react-dropzone';
const mockUseDropzone = useDropzone as jest.MockedFunction<typeof useDropzone>;

describe('FileDropzone', () => {
  const mockOnFilesSelected = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    
    // Default mock implementation
    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: [],
      rejectedFiles: []
    } as any);
  });

  it('renders dropzone with default state', () => {
    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(screen.getByTestId('dropzone')).toBeInTheDocument();
    expect(screen.getByTestId('file-input')).toBeInTheDocument();
    expect(screen.getByText('Drag & drop files here, or')).toBeInTheDocument();
    expect(screen.getByText('browse')).toBeInTheDocument();
    expect(screen.getByText('Support for images and videos up to 100MB each')).toBeInTheDocument();
  });

  it('shows drag active state', () => {
    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: true,
      isDragReject: false,
      acceptedFiles: [],
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    const dropzone = screen.getByTestId('dropzone');
    expect(dropzone).toHaveClass('drag-active');
  });

  it('shows drag reject state', () => {
    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: true,
      acceptedFiles: [],
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    const dropzone = screen.getByTestId('dropzone');
    expect(dropzone).toHaveClass('drag-reject');
  });

  it('shows disabled state', () => {
    render(<FileDropzone onFilesSelected={mockOnFilesSelected} disabled={true} />);

    const dropzone = screen.getByTestId('dropzone');
    expect(dropzone).toHaveClass('disabled');
  });

  it('calls onFilesSelected when files are accepted', () => {
    const mockFiles = [
      new File(['content1'], 'test1.jpg', { type: 'image/jpeg' }),
      new File(['content2'], 'test2.png', { type: 'image/png' })
    ];

    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: mockFiles,
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(mockOnFilesSelected).toHaveBeenCalledWith(mockFiles);
  });

  it('validates file count limit', () => {
    const mockFiles = Array.from({ length: 15 }, (_, i) => 
      new File(['content'], `test${i}.jpg`, { type: 'image/jpeg' })
    );

    // Mock window.alert
    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: mockFiles,
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(alertSpy).toHaveBeenCalledWith('You can only select up to 10 files at once.');
    expect(mockOnFilesSelected).not.toHaveBeenCalled();

    alertSpy.mockRestore();
  });

  it('validates file size', () => {
    const largeFile = new File(['content'], 'large.jpg', { type: 'image/jpeg' });
    Object.defineProperty(largeFile, 'size', { value: 150 * 1024 * 1024 }); // 150MB

    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: [largeFile],
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(alertSpy).toHaveBeenCalledWith('large.jpg is larger than 100MB and will be skipped.');
    expect(mockOnFilesSelected).toHaveBeenCalledWith([]);

    alertSpy.mockRestore();
  });

  it('validates file type', () => {
    const invalidFile = new File(['content'], 'test.txt', { type: 'text/plain' });

    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: [invalidFile],
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(alertSpy).toHaveBeenCalledWith('test.txt is not a supported media file and will be skipped.');
    expect(mockOnFilesSelected).toHaveBeenCalledWith([]);

    alertSpy.mockRestore();
  });

  it('handles rejected files', () => {
    const rejectedFile = {
      file: new File(['content'], 'test.exe', { type: 'application/x-executable' }),
      errors: [{ code: 'file-invalid-type', message: 'File type not accepted' }]
    };

    const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});

    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: [],
      rejectedFiles: [rejectedFile]
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(alertSpy).toHaveBeenCalledWith('test.exe: File type not accepted');

    alertSpy.mockRestore();
  });

  it('configures dropzone with correct options', () => {
    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(mockUseDropzone).toHaveBeenCalledWith({
      accept: {
        'image/*': ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'],
        'video/*': ['.mp4', '.avi', '.mov', '.wmv', '.flv', '.webm']
      },
      multiple: true,
      disabled: false,
      onDrop: expect.any(Function)
    });
  });

  it('passes disabled prop to dropzone', () => {
    render(<FileDropzone onFilesSelected={mockOnFilesSelected} disabled={true} />);

    expect(mockUseDropzone).toHaveBeenCalledWith(
      expect.objectContaining({
        disabled: true
      })
    );
  });

  it('shows correct file count limit text', () => {
    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(screen.getByText(/Maximum.*10.*files at once/)).toBeInTheDocument();
  });

  it('handles empty file selection', () => {
    mockUseDropzone.mockReturnValue({
      getRootProps: jest.fn(() => ({ 'data-testid': 'dropzone' })),
      getInputProps: jest.fn(() => ({ 'data-testid': 'file-input' })),
      isDragActive: false,
      isDragReject: false,
      acceptedFiles: [],
      rejectedFiles: []
    } as any);

    render(<FileDropzone onFilesSelected={mockOnFilesSelected} />);

    expect(mockOnFilesSelected).not.toHaveBeenCalled();
  });
});