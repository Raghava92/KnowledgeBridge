import type { KnowledgeItem, KnowledgeMetadata } from '../domain/knowledge';
import {
  knowledgeItemSchema,
  knowledgeMetadataSchema,
  validateKnowledgeFile,
} from '../domain/knowledge';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';
import { z } from 'zod';
export const workspaceSaveSchema = z.object({
  workspaceId: z.string().min(1).optional(),
  metadata: knowledgeMetadataSchema,
  notes: z.string(),
  files: z.array(
    z
      .instanceof(File)
      .refine((file) => file.size > 0 && Boolean(file.name), 'Choose non-empty files.'),
  ),
  removeFileIds: z
    .array(z.string().min(1))
    .refine((ids) => new Set(ids).size === ids.length, 'File identifiers must be unique.'),
  removeOriginal: z.boolean(),
});
export type WorkspaceSaveInput = z.infer<typeof workspaceSaveSchema>;
export interface FileService {
  saveWorkspace?(input: WorkspaceSaveInput, requestId: string): Promise<KnowledgeItem>;
  updateMetadata?(id: string, metadata: KnowledgeMetadata): Promise<KnowledgeItem>;
  uploadMany?(
    files: File[],
    requestId: string,
    metadata: KnowledgeMetadata,
    workspaceId?: string,
  ): Promise<KnowledgeItem>;
  render?(id: string, signal?: AbortSignal, attachmentId?: string): Promise<File>;
  read(
    id: string,
    purpose: 'open' | 'download',
    signal?: AbortSignal,
    attachmentId?: string,
  ): Promise<File>;
  replace(
    id: string,
    file: File,
    requestId: string,
    metadata: KnowledgeMetadata,
  ): Promise<KnowledgeItem>;
}
export interface FileTransport {
  saveWorkspace?(input: WorkspaceSaveInput, requestId: string): Promise<unknown>;
  updateMetadata?(id: string, metadata: KnowledgeMetadata): Promise<unknown>;
  uploadMany?(
    files: File[],
    requestId: string,
    metadata: KnowledgeMetadata,
    workspaceId?: string,
  ): Promise<unknown>;
  render?(id: string, signal?: AbortSignal, attachmentId?: string): Promise<File>;
  read(
    id: string,
    purpose: 'open' | 'download',
    signal?: AbortSignal,
    attachmentId?: string,
  ): Promise<File>;
  replace(id: string, file: File, requestId: string, metadata: KnowledgeMetadata): Promise<unknown>;
}
export function createFileService(transport: FileTransport): FileService {
  return {
    ...(transport.saveWorkspace
      ? {
          saveWorkspace: async (input: WorkspaceSaveInput, requestId: string) => {
            try {
              return parseResponse(
                knowledgeItemSchema,
                await transport.saveWorkspace!(
                  workspaceSaveSchema.parse(input),
                  z.string().min(1).parse(requestId),
                ),
              );
            } catch (error) {
              throw error instanceof z.ZodError
                ? new ServiceError('validation')
                : normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.updateMetadata
      ? {
          updateMetadata: async (id: string, metadata: KnowledgeMetadata) => {
            try {
              return parseResponse(
                knowledgeItemSchema,
                await transport.updateMetadata!(id, knowledgeMetadataSchema.parse(metadata)),
              );
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.uploadMany
      ? {
          uploadMany: async (
            files: File[],
            requestId: string,
            metadata: KnowledgeMetadata,
            workspaceId?: string,
          ) => {
            try {
              if (
                !files.length ||
                files.some((file) => !(file instanceof File) || !file.name || file.size === 0)
              )
                throw new ServiceError('validation', 'Choose non-empty files.');
              return parseResponse(
                knowledgeItemSchema,
                await transport.uploadMany!(
                  files,
                  requestId,
                  knowledgeMetadataSchema.parse(metadata),
                  workspaceId,
                ),
              );
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.render
      ? {
          render: async (id: string, signal?: AbortSignal, attachmentId?: string) => {
            try {
              const file = await transport.render!(id, signal, attachmentId);
              if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.pdf'))
                throw new ServiceError('validation', 'The document renderer must return a PDF.');
              return file;
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    async read(id, purpose, signal, attachmentId) {
      try {
        const file = await transport.read(id, purpose, signal, attachmentId);
        if (!(file instanceof File))
          throw new ServiceError('validation', 'The original file is unavailable.');
        return file;
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async replace(id, file, requestId, metadata) {
      try {
        const problem = validateKnowledgeFile(file);
        if (problem) throw new ServiceError('validation', problem);
        return parseResponse(
          knowledgeItemSchema,
          await transport.replace(id, file, requestId, knowledgeMetadataSchema.parse(metadata)),
        );
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
  };
}
