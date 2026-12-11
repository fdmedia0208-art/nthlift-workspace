import { LegalPage } from '@/components/legal-page';

export const metadata = { title: 'Terms of use' };

export default function TermsPage() {
  return (
    <LegalPage title="NthLift Workspace — Terms of use" updated="11 December 2026">
      <p>
        NthLift Workspace is a private, internal tool for NthLift staff. Accounts are created by an NthLift administrator; there is no public sign-up.
      </p>
      <h2>Use of the app</h2>
      <ul>
        <li>Use the app only for NthLift work, and keep your password private.</li>
        <li>Only upload files and links you are allowed to share with the team and the client.</li>
        <li>Client material stays confidential and must not be shared outside NthLift without permission.</li>
      </ul>
      <h2>Accounts</h2>
      <p>Administrators can change roles, deactivate accounts and remove content. Access ends when you leave NthLift.</p>
      <h2>Availability</h2>
      <p>The app is provided as-is for internal use and may change or be briefly unavailable during maintenance.</p>
      <h2>Contact</h2>
      <p>Questions: <a className="text-blue-700 underline" href="mailto:abi@nthlift.com">abi@nthlift.com</a>. See also the <a className="text-blue-700 underline" href="/privacy">privacy policy</a>.</p>
    </LegalPage>
  );
}
