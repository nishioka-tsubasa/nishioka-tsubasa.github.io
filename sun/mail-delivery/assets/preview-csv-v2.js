import { composeScreen } from './composer.js';
import { contactsScreen, detailScreen, reportScreen } from './contacts.js';
import { importScreens } from './import-csv-v2.js';
import { audienceScreen, confirmationScreen, mailsScreen, mainScreen } from './mails.js';
import { recipientScreens } from './recipient.js';
import { settingsScreens } from './settings.js';
import { previewTools, query, screen, status } from './ui.js';

const screens = {
    Main: mainScreen, Contacts: contactsScreen, ContactDetail: detailScreen,
    Mails: mailsScreen, Compose: composeScreen, ComposeText: composeScreen,
    Audience: audienceScreen, SendConfirm: confirmationScreen, Report: reportScreen,
    ...importScreens, ...recipientScreens, ...settingsScreens,
};

previewTools();
screens[screen]?.();
if (query.has('restored') && screen === 'Unsubscribe') status('配信停止を取り消しました。');
if (query.has('reservation') && screen === 'Main') status('メールを予約しました（見本）。');
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
