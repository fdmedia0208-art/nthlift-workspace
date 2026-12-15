import { UploadProvider } from '@/components/storage/uploads';

/** Uploads keep running while you move between Storage folders. */
export default function StorageLayout({ children }: { children: React.ReactNode }) {
  return <UploadProvider>{children}</UploadProvider>;
}
