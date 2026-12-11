import { LegalPage } from '@/components/legal-page';

export const metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <LegalPage title="NthLift Workspace — Privacy policy" updated="11 December 2026">
      <p>
        NthLift Workspace (“the app”) is the internal task-management tool of NthLift, a creative agency. It is used only by
        NthLift staff with accounts created by an NthLift administrator. This policy explains what information the app handles and why.
      </p>

      <h2>Information we store</h2>
      <ul>
        <li>Staff account details: name, work email, job title, optional WhatsApp number and profile photo.</li>
        <li>Work content: tasks, clients, deadlines, comments, team chat messages, links and files uploaded to tasks.</li>
        <li>Activity history (who changed what and when) and notification settings, including phone push-notification subscriptions.</li>
      </ul>

      <h2>Google user data</h2>
      <p>
        An NthLift administrator can connect the company’s Google Drive so that files uploaded to tasks are saved there. The app requests
        only the <b>Google Drive “drive.file”</b> permission, which lets it create files and folders and read back only the files it created
        itself. It cannot see, change or delete any other files in that Google Drive. It also reads the connected account’s email address so the
        administrator can see which Google account is connected.
      </p>
      <ul>
        <li>Google data is used only to store and show task files to NthLift staff who are allowed to see that task.</li>
        <li>It is not sold, not used for advertising, and not shared with anyone outside NthLift, except the service providers listed below that run the app.</li>
        <li>No person reads Google data except NthLift staff working on the task, or when needed for security or to comply with the law.</li>
        <li>
          The app’s use and transfer of information received from Google APIs adheres to the{' '}
          <a className="text-blue-700 underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>,
          including the Limited Use requirements.
        </li>
        <li>The administrator can disconnect Google Drive at any time in Settings → Integrations, or remove access at myaccount.google.com → Security → Third-party access.</li>
      </ul>

      <h2>Where data is kept</h2>
      <p>
        The database and login service run on Supabase; the app is hosted on Vercel; task files are stored in the connected Google Drive
        (or in Supabase Storage if Drive is not connected). Data is sent over encrypted connections, access is limited by role, and staff can
        only see tasks they are allowed to see.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Data is kept while it is needed for NthLift’s work. Administrators can delete tasks, files and user accounts; deleted Drive files go to
        the Drive bin and are removed by Google after 30 days.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or requests about your data: contact the NthLift administrator at{' '}
        <a className="text-blue-700 underline" href="mailto:abi@nthlift.com">abi@nthlift.com</a>.
      </p>
    </LegalPage>
  );
}
