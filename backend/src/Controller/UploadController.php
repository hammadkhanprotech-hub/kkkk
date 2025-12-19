<?php

namespace App\Controller;

use Symfony\Bundle\FrameworkBundle\Controller\AbstractController;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Annotation\Route;
use App\Service\ChunkedUploadService;
use App\Service\FileValidationService;
use Psr\Log\LoggerInterface;

#[Route('/api/upload', name: 'api_upload_')]
class UploadController extends AbstractController
{
    private ChunkedUploadService $uploadService;
    private FileValidationService $validationService;
    private LoggerInterface $logger;

    public function __construct(
        ChunkedUploadService $uploadService,
        FileValidationService $validationService,
        LoggerInterface $logger
    ) {
        $this->uploadService = $uploadService;
        $this->validationService = $validationService;
        $this->logger = $logger;
    }

    #[Route('/initiate', name: 'initiate', methods: ['POST'])]
    public function initiateUpload(Request $request): JsonResponse
    {
        try {
            $data = json_decode($request->getContent(), true);
            
            if (!$data || !isset($data['filename'], $data['fileSize'], $data['fileType'])) {
                return new JsonResponse([
                    'error' => 'Missing required fields: filename, fileSize, fileType'
                ], Response::HTTP_BAD_REQUEST);
            }

            // Validate file type and size
            $validation = $this->validationService->validateFile(
                $data['filename'],
                $data['fileSize'],
                $data['fileType']
            );

            if (!$validation['valid']) {
                return new JsonResponse([
                    'error' => $validation['message']
                ], Response::HTTP_BAD_REQUEST);
            }

            // Generate upload session
            $uploadSession = $this->uploadService->initiateUpload(
                $data['filename'],
                $data['fileSize'],
                $data['fileType'],
                $data['md5Hash'] ?? null
            );

            $this->logger->info('Upload initiated', [
                'uploadId' => $uploadSession['uploadId'],
                'filename' => $data['filename'],
                'fileSize' => $data['fileSize'],
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse($uploadSession);

        } catch (\Exception $e) {
            $this->logger->error('Upload initiation failed', [
                'error' => $e->getMessage(),
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse([
                'error' => 'Upload initiation failed'
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }

    #[Route('/chunk', name: 'chunk', methods: ['POST'])]
    public function uploadChunk(Request $request): JsonResponse
    {
        try {
            $uploadId = $request->request->get('uploadId');
            $chunkIndex = (int) $request->request->get('chunkIndex');
            $chunkFile = $request->files->get('chunk');

            if (!$uploadId || !$chunkFile) {
                return new JsonResponse([
                    'error' => 'Missing uploadId or chunk file'
                ], Response::HTTP_BAD_REQUEST);
            }

            // Validate chunk size (should be 1MB or less for last chunk)
            if ($chunkFile->getSize() > 1024 * 1024) {
                return new JsonResponse([
                    'error' => 'Chunk size exceeds 1MB limit'
                ], Response::HTTP_BAD_REQUEST);
            }

            $result = $this->uploadService->processChunk($uploadId, $chunkIndex, $chunkFile);

            if (!$result['success']) {
                return new JsonResponse([
                    'error' => $result['message']
                ], Response::HTTP_BAD_REQUEST);
            }

            $this->logger->debug('Chunk uploaded', [
                'uploadId' => $uploadId,
                'chunkIndex' => $chunkIndex,
                'chunkSize' => $chunkFile->getSize(),
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse($result);

        } catch (\Exception $e) {
            $this->logger->error('Chunk upload failed', [
                'error' => $e->getMessage(),
                'uploadId' => $uploadId ?? 'unknown',
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse([
                'error' => 'Chunk upload failed'
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }

    #[Route('/finalize', name: 'finalize', methods: ['POST'])]
    public function finalizeUpload(Request $request): JsonResponse
    {
        try {
            $data = json_decode($request->getContent(), true);
            $uploadId = $data['uploadId'] ?? null;

            if (!$uploadId) {
                return new JsonResponse([
                    'error' => 'Missing uploadId'
                ], Response::HTTP_BAD_REQUEST);
            }

            $result = $this->uploadService->finalizeUpload($uploadId);

            if (!$result['success']) {
                return new JsonResponse([
                    'error' => $result['message']
                ], Response::HTTP_BAD_REQUEST);
            }

            $this->logger->info('Upload finalized', [
                'uploadId' => $uploadId,
                'filename' => $result['filename'],
                'finalPath' => $result['filePath'],
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse($result);

        } catch (\Exception $e) {
            $this->logger->error('Upload finalization failed', [
                'error' => $e->getMessage(),
                'uploadId' => $uploadId ?? 'unknown',
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse([
                'error' => 'Upload finalization failed'
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }

    #[Route('/status/{uploadId}', name: 'status', methods: ['GET'])]
    public function getUploadStatus(string $uploadId): JsonResponse
    {
        try {
            $status = $this->uploadService->getUploadStatus($uploadId);

            if (!$status) {
                return new JsonResponse([
                    'error' => 'Upload session not found'
                ], Response::HTTP_NOT_FOUND);
            }

            return new JsonResponse($status);

        } catch (\Exception $e) {
            $this->logger->error('Status check failed', [
                'error' => $e->getMessage(),
                'uploadId' => $uploadId
            ]);

            return new JsonResponse([
                'error' => 'Status check failed'
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }

    #[Route('/cancel/{uploadId}', name: 'cancel', methods: ['DELETE'])]
    public function cancelUpload(string $uploadId, Request $request): JsonResponse
    {
        try {
            $result = $this->uploadService->cancelUpload($uploadId);

            $this->logger->info('Upload cancelled', [
                'uploadId' => $uploadId,
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse($result);

        } catch (\Exception $e) {
            $this->logger->error('Upload cancellation failed', [
                'error' => $e->getMessage(),
                'uploadId' => $uploadId,
                'ip' => $request->getClientIp()
            ]);

            return new JsonResponse([
                'error' => 'Upload cancellation failed'
            ], Response::HTTP_INTERNAL_SERVER_ERROR);
        }
    }
}