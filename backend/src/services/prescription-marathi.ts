const labels: Record<string, string> = {
  continued: 'पुढे चालू',
  'Prescription date': 'औषधपत्राची तारीख',
  'Patient history': 'रुग्णाचा वैद्यकीय इतिहास',
  'Diagnosis continued': 'निदान पुढे चालू',
  'Height / Weight': 'उंची / वजन',
  Medicine: 'औषध',
  Route: 'औषध घेण्याचा मार्ग',
  Advice: 'सल्ला',
  'Treatment provided': 'दिलेला उपचार',
  'General suggestions': 'सर्वसाधारण सूचना',
  'Investigations / Advice': 'तपासण्या / सल्ला',
  Instructions: 'सूचना',
  Precautions: 'घ्यावयाची काळजी',
  'Suggested treatments': 'सुचवलेले उपचार',
  'Doctor signature': 'डॉक्टरांची स्वाक्षरी',
};

export function marathiLabel(label: string) {
  return labels[label] ?? label;
}
