<?php

namespace App\Tests\Unit\Service;

use App\Service\ChunkedUploadService;
use App\Service\FileValidationService;
use PHPUnit\Framework\TestCase;
use PHPUnit\Framework\MockObject\MockObject;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\Filesystem\Filesystem;

class ChunkedUploadServiceTest extends TestCase
{
    private ChunkedUploadService $chunkedUploadService;
    private FileValidationService|MockObject $fileValidationService;
    private Filesystem|MockObject $filesystem;
    private string $uploadDir;
    private string $tempDir;

    protected function setUp(): void
    {
        $this->fileValidationService = $this->createMock(FileValidationService::class);
        $this->filesystem = $this->createMock(Filesystem::class);
        $this->uploadDir = '/tmp/test_uploads';
        $this->tempDir = '/tmp/test_temp';
        
        $this->chunkedUploadService = new ChunkedUploadService(
            $this->fileValidationService,
            $this->filesystem,
            $this->uploadDir,
            $this->tempDir
        );
    }

    public function testInitiateUpload(): void
    {
        $filename = 'test.jpg';
        $fileSize = 5242880; // 5MB
        $mimeType = 'image/jpeg';
        $md5Hash = 'abc123def456';

        $this->fileValidationService
            ->expects($this->once())
            ->method('validateFileInfo')
            ->with($filename, $fileSize, $mimeType)
            ->willReturn(true);

        $this->fileValidationService
            ->expects($this->once())
            ->method('checkDuplicate')
            ->with($md5Hash)
            ->willReturn(null);

        $this->filesystem
            ->expects($this->once())
            ->method('exists')
            ->willReturn(false);

        $this->filesystem
            ->expects($this->once())
            ->method('mkdir');

        $result = $this->chunkedUploadService->initiateUpload($filename, $fileSize, $mimeType, $md5Hash);

        $this->assertIsArray($result);
        $this->assertArrayHasKey('uploadId', $result);
        $this->assertArrayHasKey('chunkSize', $result);
        $this->assertArrayHasKey('totalChunks', $result);
        $this->assertEquals(1048576, $result['chunkSize']); // 1MB
        $this->assertEquals(5, $result['totalChunks']); // 5MB / 1MB = 5 chunks
    }

    public function testInitiateUploadWithDuplicate(): void
    {
        $filename = 'test.jpg';
        $fileSize = 1048576;
        $mimeType = 'image/jpeg';
        $md5Hash = 'duplicate123';
        $existingPath = '/uploads/existing/test.jpg';

        $this->fileValidationService
            ->expects($this->once())
            ->method('validateFileInfo')
            ->willReturn(true);

        $this->fileValidationService
            ->expects($this->once())
            ->method('checkDuplicate')
            ->willReturn($existingPath);

        $result = $this->chunkedUploadService->initiateUpload($filename, $fileSize, $mimeType, $md5Hash);

        $this->assertIsArray($result);
        $this->assertArrayHasKey('isDuplicate', $result);
        $this->assertTrue($result['isDuplicate']);
        $this->assertEquals($existingPath, $result['filePath']);
    }

    public function testUploadChunk(): void
    {
        $uploadId = 'test-upload-123';
        $chunkIndex = 0;
        $chunkData = 'test chunk data';

        // Mock uploaded file
        $uploadedFile = $this->createMock(UploadedFile::class);
        $uploadedFile->method('isValid')->willReturn(true);
        $uploadedFile->method('getContent')->willReturn($chunkData);

        $this->filesystem
            ->expects($this->once())
            ->method('exists')
            ->willReturn(true);

        $this->filesystem
            ->expects($this->once())
            ->method('dumpFile');

        $result = $this->chunkedUploadService->uploadChunk($uploadId, $chunkIndex, $uploadedFile);

        $this->assertIsArray($result);
        $this->assertTrue($result['success']);
        $this->assertEquals($chunkIndex, $result['chunkIndex']);
    }

    public function testUploadChunkInvalidUploadId(): void
    {
        $uploadId = 'invalid-upload-123';
        $chunkIndex = 0;
        $uploadedFile = $this->createMock(UploadedFile::class);

        $this->filesystem
            ->expects($this->once())
            ->method('exists')
            ->willReturn(false);

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Invalid upload ID');

        $this->chunkedUploadService->uploadChunk($uploadId, $chunkIndex, $uploadedFile);
    }

    public function testFinalizeUpload(): void
    {
        $uploadId = 'test-upload-123';
        $filename = 'test.jpg';
        $totalChunks = 3;
        $md5Hash = 'abc123def456';

        // Mock upload metadata
        $metadata = [
            'filename' => $filename,
            'totalChunks' => $totalChunks,
            'md5Hash' => $md5Hash,
            'mimeType' => 'image/jpeg'
        ];

        $this->filesystem
            ->expects($this->exactly(2))
            ->method('exists')
            ->willReturnOnConsecutiveCalls(true, true); // temp dir exists, all chunks exist

        // Mock reading metadata
        $metadataJson = json_encode($metadata);
        $this->filesystem
            ->expects($this->once())
            ->method('readFile')
            ->willReturn($metadataJson);

        // Mock chunk files exist
        for ($i = 0; $i < $totalChunks; $i++) {
            $this->filesystem
                ->expects($this->any())
                ->method('exists')
                ->willReturn(true);
        }

        $this->filesystem
            ->expects($this->once())
            ->method('mkdir'); // Create final upload directory

        $this->filesystem
            ->expects($this->once())
            ->method('dumpFile'); // Write final file

        $this->filesystem
            ->expects($this->once())
            ->method('remove'); // Remove temp directory

        $this->fileValidationService
            ->expects($this->once())
            ->method('validateUploadedFile')
            ->willReturn(true);

        $result = $this->chunkedUploadService->finalizeUpload($uploadId);

        $this->assertIsArray($result);
        $this->assertTrue($result['success']);
        $this->assertEquals($filename, $result['filename']);
        $this->assertArrayHasKey('filePath', $result);
    }

    public function testGenerateUploadId(): void
    {
        $reflection = new \ReflectionClass($this->chunkedUploadService);
        $method = $reflection->getMethod('generateUploadId');
        $method->setAccessible(true);

        $uploadId1 = $method->invoke($this->chunkedUploadService);
        $uploadId2 = $method->invoke($this->chunkedUploadService);

        $this->assertIsString($uploadId1);
        $this->assertIsString($uploadId2);
        $this->assertNotEquals($uploadId1, $uploadId2);
        $this->assertEquals(32, strlen($uploadId1)); // MD5 hash length
    }
}