import React, { useState } from 'react';
import { UploadCloud, History, FileText, Users } from 'lucide-react';
import type { PriceCategory, PriceDocument, PriceItem, PriceNote, PriceVersion } from '@/types';
import { UploadPublishTab } from './admin/UploadPublishTab';
import { VersionsTab } from './admin/VersionsTab';
import { DocumentsAdminTab } from './admin/DocumentsAdminTab';
import { UsersAdminTab } from './admin/UsersAdminTab';

interface AdminViewProps {
  categories: PriceCategory[];
  versions: PriceVersion[];
  itemsByVersion: Record<string, PriceItem[]>;
  notesByVersion: Record<string, PriceNote[]>;
  documents: PriceDocument[];
  userId: string;
  onRefreshAll: (focusCategory?: string) => Promise<void>;
}

type AdminSubTab = 'upload' | 'versions' | 'documents' | 'users';

export const AdminView: React.FC<AdminViewProps> = ({
  categories,
  versions,
  itemsByVersion,
  notesByVersion,
  documents,
  userId,
  onRefreshAll,
}) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('upload');

  const tabs: Array<{ id: AdminSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'upload', label: 'Tải lên Excel & Phát hành', icon: <UploadCloud className="w-4 h-4" /> },
    { id: 'versions', label: 'Phiên bản & Khôi phục', icon: <History className="w-4 h-4" /> },
    { id: 'documents', label: 'Kho Tài liệu gốc', icon: <FileText className="w-4 h-4" /> },
    { id: 'users', label: 'Tài khoản Nhân viên', icon: <Users className="w-4 h-4" /> },
  ];

  return (
    <div className="h-full flex flex-col bg-slate-50 overflow-hidden">
      <div className="bg-white border-b border-slate-200 px-6 pt-3 flex items-center gap-1 shrink-0 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap cursor-pointer ${
              subTab === t.id
                ? 'border-blue-700 text-blue-800'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {subTab === 'upload' && (
          <UploadPublishTab
            categories={categories}
            itemsByVersion={itemsByVersion}
            notesByVersion={notesByVersion}
            userId={userId}
            onPublished={async (cat) => {
              await onRefreshAll(cat);
            }}
          />
        )}
        {subTab === 'versions' && (
          <VersionsTab
            categories={categories}
            versions={versions}
            onRefresh={async () => {
              await onRefreshAll();
            }}
          />
        )}
        {subTab === 'documents' && (
          <DocumentsAdminTab
            categories={categories}
            documents={documents}
            userId={userId}
            onRefresh={async () => {
              await onRefreshAll();
            }}
          />
        )}
        {subTab === 'users' && <UsersAdminTab currentUserId={userId} />}
      </div>
    </div>
  );
};
