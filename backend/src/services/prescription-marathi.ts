const labels: Record<string, string> = {
  Ref: 'संदर्भ',
  Rx: 'औषधपत्र',
  continued: 'पुढे चालू',
  'Prescription continued': 'औषधपत्र पुढे चालू',
  'Prescription reference below': 'औषधपत्राचा संदर्भ खाली दिला आहे',
  'Prescription reference': 'औषधपत्राचा संदर्भ',
  'Prescription date': 'औषधपत्राची तारीख',
  'Visit type': 'भेटीचा प्रकार',
  'Consultation details': 'सल्लामसलतीचा तपशील',
  'Consultation notes': 'सल्लामसलतीच्या नोंदी',
  'Patient history': 'रुग्णाचा वैद्यकीय इतिहास',
  'Diagnosis continued': 'निदान पुढे चालू',
  'Height / Weight': 'उंची / वजन',
  Medicine: 'औषध',
  Dose: 'मात्रा',
  Frequency: 'किती वेळा',
  Duration: 'कालावधी',
  Route: 'औषध घेण्याचा मार्ग',
  Timing: 'वेळ',
  'Application instructions': 'वापरण्याच्या सूचना',
  Advice: 'सल्ला',
  'Treatment provided': 'दिलेला उपचार',
  'General suggestions': 'सर्वसाधारण सूचना',
  'Investigations / Advice': 'तपासण्या / सल्ला',
  Instructions: 'सूचना',
  Precautions: 'घ्यावयाची काळजी',
  'Suggested treatments': 'सुचवलेले उपचार',
  'Doctor signature': 'डॉक्टरांची स्वाक्षरी',
};

const directions: Record<string, string> = {
  morning: 'सकाळी', afternoon: 'दुपारी', evening: 'संध्याकाळी', night: 'रात्री',
  'morning and afternoon': 'सकाळी आणि दुपारी', 'morning and night': 'सकाळी आणि रात्री',
  'every 5–6 hours': 'दर ५ ते ६ तासांनी', 'twice a week': 'आठवड्यातून दोनदा',
  'once daily': 'दिवसातून एकदा', daily: 'दररोज', 'twice daily': 'दिवसातून दोनदा',
  'before breakfast': 'नाश्त्यापूर्वी', 'after breakfast': 'नाश्त्यानंतर',
  'before dinner': 'रात्रीच्या जेवणापूर्वी', 'after dinner': 'रात्रीच्या जेवणानंतर',
  'after food': 'जेवणानंतर', 'before food': 'जेवणापूर्वी', 'at bedtime': 'झोपण्यापूर्वी',
  'for today': 'फक्त आजसाठी', none: 'नाही',
  '1 tablet': '१ गोळी', '1/2 tablet': 'अर्धी गोळी', '1 capsule': '१ कॅप्सूल',
  'apply a thin layer': 'पातळ थर लावा', 'apply 2–3 drops': '२ ते ३ थेंब लावा',
  'one fingertip unit': 'बोटाच्या टोकाएवढे प्रमाण', 'use as face wash': 'चेहरा धुण्यासाठी वापरा',
  'use as shampoo': 'शॅम्पूप्रमाणे वापरा', 'as directed': 'दिलेल्या सूचनांनुसार',
  oral: 'तोंडावाटे', topical: 'बाहेरून लावण्यासाठी',
  'video consultation': 'व्हिडिओद्वारे सल्लामसलत',
  'apply 1 ml on the crown area of the scalp.': 'टाळूच्या वरच्या भागावर १ मि.ली. लावा.',
  'apply for 5 minutes and wash.': 'लावून ५ मिनिटांनी धुवा.',
  'apply overnight on the scalp.': 'टाळूवर लावून रात्रभर तसेच ठेवा.',
  'apply on the full body below the neck.': 'मानेखालील संपूर्ण शरीरावर लावा.',
  'apply 1 ml on the scalp at night.': 'रात्री टाळूवर १ मि.ली. लावा.',
  'apply 1 ml on the scalp in the morning.': 'सकाळी टाळूवर १ मि.ली. लावा.',
  'regular exercise': 'नियमित व्यायाम करा',
  'dietary modification': 'आहारात बदल करा',
  'high protein diet': 'प्रथिनयुक्त आहार घ्या',
  'use sunscreen daily': 'दररोज सनस्क्रीन वापरा',
  'keep the treatment area moisturised': 'उपचार केलेल्या भागातील त्वचा ओलसर ठेवा',
};

export function marathiDigits(value: number | string) {
  return String(value).replace(/\d/g, (digit) => '०१२३४५६७८९'[Number(digit)]);
}

export function marathiLabel(label: string) {
  return labels[label] ?? label;
}

export function marathiDirection(value?: string | null) {
  if (!value) return value;
  const key = value.trim().toLowerCase().replace(/\s+/g, ' ');
  if (Object.hasOwn(directions, key)) return directions[key];
  const days = /^(?:for )?(\d+) days?$/.exec(key);
  if (days) return `${marathiDigits(days[1])} दिवस`;
  const hours = /^every (\d+) hours?$/.exec(key);
  if (hours) return `दर ${marathiDigits(hours[1])} तासांनी`;
  const volume = /^(\d+(?:\.\d+)?)\s*ml$/.exec(key);
  if (volume) return `${marathiDigits(volume[1])} मि.ली.`;
  return value;
}
