/**
 * Hindi (hi) starter language pack for SalTrack.
 * Any missing key automatically falls back to English in `src/lib/i18n.ts`.
 */

import type { TranslationKey } from '../i18n';

export const hi: Partial<Record<TranslationKey, string>> = {
  'app.name': 'SalTrack',
  'app.subtitle': 'स्टाफ एवं आउटपुट वेतन',
  'app.brand': 'Saltrix द्वारा',
  'nav.dashboard': 'डैशबोर्ड',
  'nav.employees': 'कर्मचारी',
  'nav.rates': 'दरें व इकाइयाँ',
  'nav.worklog': 'कार्य लॉग',
  'nav.attendance': 'उपस्थिति व शिफ्ट',
  'nav.payroll': 'वेतन व चक्र',
  'nav.advances': 'अग्रिम व ऋण',
  'nav.ledger': 'वेतन व चक्र',
  'nav.audit': 'ऑडिट लॉग',
  'nav.settings': 'सेटिंग्स',
  'navGroup.overview': 'सारांश',
  'navGroup.workforce': 'कार्यबल',
  'navGroup.operations': 'संचालन',
  'navGroup.money': 'वित्त',
  'navGroup.governance': 'शासन',
  'navGroup.system': 'सिस्टम',
  'fy.active': 'सक्रिय वित्त वर्ष',
  'fy.nonCurrentBanner':
    'संग्रहित वित्त वर्ष ({fy}) देख रहे हैं। बदलाव से पहले प्रभाव पूर्वावलोकन और ऑडिट लॉग होगा।',
  'theme.light': 'लाइट',
  'theme.dark': 'डार्क',
  'theme.highContrast': 'हाई कंट्रास्ट',
  'platform.label': 'प्लेटफ़ॉर्म',
  'storage.label': 'स्टोरेज एडाप्टर',
  'kpi.activeStaff': 'सक्रिय स्टाफ',
  'kpi.outputValue': 'कुल आउटपुट मूल्य',
  'kpi.totalPaid': 'कुल भुगतान',
  'kpi.pendingDues': 'बकाया देय',
  'kpi.advances': 'बकाया अग्रिम',
  'status.active': 'सक्रिय',
  'status.inactive': 'निष्क्रिय',
  'btn.save': 'सहेजें',
  'btn.cancel': 'रद्द करें',
  'btn.close': 'बंद करें',
  'btn.exportCsv': 'CSV निर्यात करें',
  'lock.title': 'वर्कस्पेस लॉक है',
  'lock.recoveryTitle': 'ऐप लॉक 2FA रिकवरी',
  'lock.lockNow': 'अभी लॉक करें',
  'lock.unlockPrompt': 'वर्कस्पेस कुंजी अनलॉक करने के लिए PIN या पासफ़्रेज़ दर्ज करें।',
  'lock.unlockBtn': 'अनलॉक करें',
  'lock.forgotPin': 'PIN भूल गए? 2-of-3 रिकवरी का उपयोग करें',
  'privacy.title': 'गोपनीयता नीति व कानूनी अस्वीकरण',
  'privacy.link': 'गोपनीयता व कानूनी',
  'search.placeholder': 'खोजें',
  'settings.language': 'भाषा',
  'legal.disclaimer':
    'SalTrack एक व्यावसायिक रिकॉर्ड-कीपिंग और वेतन गणना टूल है — यह प्रमाणित कर या वैधानिक फाइलिंग सॉफ्टवेयर नहीं है।',
};
