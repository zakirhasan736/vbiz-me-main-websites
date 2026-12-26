import LegalPage from '@/components/views/LegalPage';
import JsonLd from '@/components/seo/JsonLd';
import { accountDeletionContent } from '@/lib/legal-pages';
import { pageJsonLdBundle } from '@/lib/seo/json-ld';
import { pagesSeo } from '@/lib/seo/pages';

export const metadata = pagesSeo.deleteAccount;

export default function DeleteAccountPage() {
  return (
    <>
      <JsonLd data={pageJsonLdBundle('deleteAccount')} />
      <LegalPage content={accountDeletionContent} />
    </>
  );
}
