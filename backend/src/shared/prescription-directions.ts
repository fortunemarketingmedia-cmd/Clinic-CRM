const applicationInstructions = {
  'Massage 1 mL onto the crown of the scalp.': 'टाळूच्या वरच्या भागावर १ मि.ली. मसाज करून लावणे',
  'Apply to the face and neck.': 'चेहऱ्यावर आणि मानेवर लावणे',
  'Apply to the whole body within 3 minutes after bathing.': 'आंघोळीनंतर ३ मिनिटांच्या आत संपूर्ण अंगाला लावणे',
  'Apply to exposed skin.': 'उघड्या अंगाला लावणे',
  'Apply to the dark spots.': 'काळ्या डागांवर लावणे',
  'Apply to the white patches.': 'पांढऱ्या चट्ट्यांवर लावणे',
  'Apply to the hair.': 'केसांना लावणे',
  'Apply to the scalp and wash off after 5 minutes.': 'डोक्याला लावून ५ मिनिटांनी धुणे',
  'Apply to the entire scalp at night.': 'रात्री संपूर्ण डोक्याला लावणे',
  'Apply on the full body below the neck.': 'मानेपासून खाली संपूर्ण अंगाला लावणे',
  'Apply to the rash or patches.': 'रॅशवर किंवा चट्ट्यांवर लावणे',
  'Without washing the face, apply to the spots for 1 hour.': 'चेहरा न धुता डागांवर १ तास लावणे',
  'Apply to the white patches and expose them to gentle sunlight for 2 minutes.': 'पांढऱ्या चट्ट्यांवर लावून २ मिनिटे कोवळे ऊन दाखवणे',
  'Apply to pimples.': 'पिंपल्सवर लावणे',
  'Apply around the eyes.': 'डोळ्यांभोवती लावणे',
  'Apply to the face for 3 hours in the evening.': 'संध्याकाळी ३ तास चेहऱ्याला लावावे',
  'Apply to the chest and back for 5 minutes, then wash off.': 'छाती आणि पाठीला ५ मिनिटे लावून धुणे',
  'Apply to the chest and back.': 'छाती आणि पाठीला लावणे',
  'Apply to the palms and soles.': 'हात आणि पायाच्या तळव्यांना लावणे',
  'Soak the feet in warm water for 15 minutes.': 'पाय कोमट पाण्यात १५ मिनिटे भिजवून ठेवणे',
  'Apply to the lips.': 'ओठांना लावणे',
  'Apply to the neck.': 'मानेवर लावणे',
  'Apply to the armpits.': 'खाकेत लावणे',
  'Apply into the pits or depressions.': 'खड्ड्यांमध्ये जिरवणे',
  'Apply to the armpits and groin.': 'खाकेत व जांघेत लावणे',
  'Use as soap and for washing hands.': 'साबण म्हणून आणि हात धुण्यासाठी वापरणे',
} as const;

export const applicationInstructionPresets = Object.keys(applicationInstructions);

const directions: Record<string, string> = {
  morning: 'सकाळी', afternoon: 'दुपारी', evening: 'संध्याकाळी', night: 'रात्री',
  'morning and afternoon': 'सकाळी आणि दुपारी', 'morning and night': 'सकाळी आणि रात्री',
  'morning, afternoon and night': 'सकाळी, दुपारी आणि रात्री',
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
  'apply 1 ml on the scalp at night.': 'रात्री टाळूवर १ मि.ली. लावा.',
  'apply 1 ml on the scalp in the morning.': 'सकाळी टाळूवर १ मि.ली. लावा.',
  'regular exercise': 'नियमित व्यायाम करा',
  'dietary modification': 'आहारात बदल करा',
  'high protein diet': 'प्रथिनयुक्त आहार घ्या',
  'use sunscreen daily': 'दररोज सनस्क्रीन वापरा',
  'keep the treatment area moisturised': 'उपचार केलेल्या भागातील त्वचा ओलसर ठेवा',
};

const directionKey = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const marathiInstructions = new Map(Object.entries(applicationInstructions).map(([english, marathi]) => [directionKey(english), marathi]));
const englishDirections = new Map([
  ...Object.entries(directions).map(([english, marathi]) => [marathi, english[0].toUpperCase() + english.slice(1)] as const),
  ['मानेखालील संपूर्ण शरीरावर लावा.', 'Apply on the full body below the neck.'] as const,
  ...Object.entries(applicationInstructions).map(([english, marathi]) => [marathi, english] as const),
]);
const digits = '०१२३४५६७८९';

export function marathiDigits(value: number | string) {
  return String(value).replace(/\d/g, (digit) => digits[Number(digit)]);
}

export function marathiDirection(value: string): string {
  const key = directionKey(value);
  const instruction = marathiInstructions.get(key);
  if (instruction) return instruction;
  if (Object.hasOwn(directions, key)) return directions[key];
  const days = /^(?:for )?(\d+) days?$/.exec(key);
  if (days) return `${marathiDigits(days[1])} दिवस`;
  const hours = /^every (\d+) hours?$/.exec(key);
  if (hours) return `दर ${marathiDigits(hours[1])} तासांनी`;
  const volume = /^(\d+(?:\.\d+)?)\s*ml$/.exec(key);
  if (volume) return `${marathiDigits(volume[1])} मि.ली.`;
  return value;
}

export function englishDirection(value: string): string {
  const key = directionKey(value);
  const english = englishDirections.get(key);
  if (english) return english;
  const measurement = /^(?:दर )?([०-९]+(?:\.[०-९]+)?)\s*(दिवस|तासांनी|मि\.ली\.)$/.exec(key);
  if (!measurement) return value;
  const number = measurement[1].replace(/[०-९]/g, (digit) => String(digits.indexOf(digit)));
  if (measurement[2] === 'मि.ली.') return `${number} mL`;
  if (measurement[2] === 'तासांनी') return `Every ${number} ${number === '1' ? 'hour' : 'hours'}`;
  return `${number} ${number === '1' ? 'day' : 'days'}`;
}
