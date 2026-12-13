import { getMemberIdIfAuthenticated } from '@/lib/auth/session';
import { PUBLIC_PREVIEW_FILE, readSaleEditionMarkdown } from '@/lib/book/elementalAlchemyEdition';
import StudioMarkdown from '../_lib/StudioMarkdown';
import BookReader from './BookReader';

export const metadata = {
  title: 'Book · Elemental Alchemy',
};

export const dynamic = 'force-dynamic';

export default async function BookPage() {
  // BOOK-AUTH-01 (founder rulings 2026-12-13): signed-out readers get the public
  // preview (Preface through Chapter 1); signed-in members get the complete sale
  // edition, read from private storage through the member-checked loader.
  const memberId = await getMemberIdIfAuthenticated();
  const fullText = memberId ? await readSaleEditionMarkdown(memberId) : null;

  return (
    <BookReader>
      <StudioMarkdown file={PUBLIC_PREVIEW_FILE} markdown={fullText ?? undefined} />

      {!fullText && (
        <p className="mt-16 text-center text-amber-200/60 text-sm">
          {memberId ? (
            'The complete book will be here soon.'
          ) : (
            <a href="/signin?next=%2Fbook-studio%2Fbook" className="underline underline-offset-4 hover:text-amber-200/90">
              Sign in to read the complete book
            </a>
          )}
        </p>
      )}
    </BookReader>
  );
}
