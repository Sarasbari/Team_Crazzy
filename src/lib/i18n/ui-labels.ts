export type UiLang = "mr" | "hi" | "en";

export interface UiLabels {
  modeCitizen: string;
  modeOfficer: string;
  districtDemo: string;
  step1Label: string;
  step2Label: string;
  step3Label: string;
  describeTitle: string;
  describeSubtitle: string;
  complaintPlaceholder: string;
  micIdleLabel: string;
  micListening: string;
  micTranscribing: string;
  talukaLabel: string;
  localityLabel: string;
  autoDetectOption: string;
  trySampleLabel: string;
  saveCheckBtn: string;
  savingBtn: string;
  trackLabel: string;
  trackPlaceholder: string;
  trackBtn: string;
  savedPillPrefix: string;
  analyzingMessage: string;
  summaryLabel: string;
  policySummaryLabel: string;
  quickQuestionLabel: string;
  quickQuestionPlaceholder: string;
  confirmFinalizeBtn: string;
  updatingBtn: string;
  backEditBtn: string;
  receiptTitle: string;
  copyIdLabel: string;
  protectedLabel: string;
  copiedLabel: string;
  statusSubmitted: string;
  statusAssigned: string;
  statusInProgress: string;
  statusResolved: string;
  deptLabel: string;
  slaLabel: string;
  daysUnit: string;
  pendingReviewSla: string;
  protectedBanner: string;
  ackTitle: string;
  submitAnotherBtn: string;
  errTooShort: string;
  errTrackNotFound: string;
  errMicDenied: string;
}

export const UI_LABELS: Record<UiLang, UiLabels> = {
  mr: {
    modeCitizen: "नागरिक",
    modeOfficer: "अधिकारी",
    districtDemo: "नांदेड जिल्हा · डेमो",
    step1Label: "१. तक्रार",
    step2Label: "२. तपासणी",
    step3Label: "३. पावती",
    describeTitle: "तुमची नागरी तक्रार नोंदवा",
    describeSubtitle: "मराठी, हिंदी किंवा इंग्रजीत लिहा अथवा बोलून नोंदवा.",
    complaintPlaceholder:
      "उदा. कुंटूर गावात मुख्य पाण्याच्या पाईपमधून दोन दिवसांपासून पाणी गळत आहे...",
    micIdleLabel: "आवाज रेकॉर्ड करा",
    micListening: "ऐकत आहे… (कमाल ३० सेकंद)",
    micTranscribing: "Sarvam saaras:v4 द्वारे मजकूर तयार होत आहे…",
    talukaLabel: "तालुका (ऐच्छिक)",
    localityLabel: "परिसर / गाव (ऐच्छिक)",
    autoDetectOption: "स्वयंचलित ओळख",
    trySampleLabel: "नमुना तक्रार:",
    saveCheckBtn: "जतन करा आणि तपशील तपासा →",
    savingBtn: "जतन करत आहे…",
    trackLabel: "नोंदवलेली तक्रार तपासा",
    trackPlaceholder: "GRV-00801 किंवा 801",
    trackBtn: "तक्रार पहा",
    savedPillPrefix: "जतन क्रमांक",
    analyzingMessage: "नियम तपासणी व विभाग निश्चिती सुरू आहे…",
    summaryLabel: "तक्रारीचा सारांश",
    policySummaryLabel: "अधिकृत नियम व विभाग",
    quickQuestionLabel: "अतिरिक्त माहिती (ऐच्छिक)",
    quickQuestionPlaceholder: "जवळची खूण किंवा अधिक तपशील लिहा…",
    confirmFinalizeBtn: "निश्चित करा आणि अंतिम पावती पहा →",
    updatingBtn: "जतन होत आहे…",
    backEditBtn: "← मजकूर बदला",
    receiptTitle: "तक्रार सुरक्षितपणे नोंदवली गेली",
    copyIdLabel: "क्रमांक कॉपी करा",
    protectedLabel: "संरक्षित",
    copiedLabel: "कॉपी केले",
    statusSubmitted: "नोंदवली",
    statusAssigned: "नेमणूक",
    statusInProgress: "कार्यवाही",
    statusResolved: "निराकरण",
    deptLabel: "विभाग",
    slaLabel: "अपेक्षित SLA",
    daysUnit: "दिवस",
    pendingReviewSla: "अधिकारी पुनरावलोकनाधीन",
    protectedBanner:
      "ओळख गोपनीय ठेवली आहे — संवेदनशील तक्रार केवळ अधिकृत अधिकाऱ्यांसाठी",
    ackTitle: "नोंदणी पोचपावती",
    submitAnotherBtn: "नवीन तक्रार नोंदवा",
    errTooShort: "कृपया किमान ५ अक्षरांची तक्रार लिहा.",
    errTrackNotFound: "हा तक्रार क्रमांक सापडला नाही.",
    errMicDenied: "मायक्रोफोन परवानगी नाकारली आहे किंवा उपलब्ध नाही.",
  },
  hi: {
    modeCitizen: "नागरिक",
    modeOfficer: "अधिकारी",
    districtDemo: "नांदेड जिला · डेमो",
    step1Label: "1. विवरण",
    step2Label: "2. जांच",
    step3Label: "3. रसीद",
    describeTitle: "अपनी नागरिक शिकायत दर्ज करें",
    describeSubtitle: "मराठी, हिंदी या अंग्रेजी में लिखें या बोलकर दर्ज करें।",
    complaintPlaceholder:
      "उदा. कुंटूर क्षेत्र में मुख्य पानी की पाइपलाइन से दो दिनों से पानी बह रहा है...",
    micIdleLabel: "आवाज़ रिकॉर्ड करें",
    micListening: "सुन रहे हैं… (अधिकतम 30 सेकंड)",
    micTranscribing: "Sarvam saaras:v4 से टेक्स्ट बन रहा है…",
    talukaLabel: "तालुका (वैकल्पिक)",
    localityLabel: "क्षेत्र / गांव (वैकल्पिक)",
    autoDetectOption: "स्वतः पहचान",
    trySampleLabel: "नमूना शिकायत:",
    saveCheckBtn: "सहेजें और विवरण जांचें →",
    savingBtn: "सहेज रहे हैं…",
    trackLabel: "मौजूदा शिकायत ट्रैक करें",
    trackPlaceholder: "GRV-00801 या 801",
    trackBtn: "ट्रैक करें",
    savedPillPrefix: "सहेजा गया",
    analyzingMessage: "नीति जांच और विभाग मिलान चल रहा है…",
    summaryLabel: "शिकायत सारांश",
    policySummaryLabel: "निर्धारित नीति व विभाग",
    quickQuestionLabel: "अतिरिक्त जानकारी (वैकल्पिक)",
    quickQuestionPlaceholder: "नजदीकी स्थान चिह्न या विवरण जोड़ें…",
    confirmFinalizeBtn: "पुष्टि करें और रसीद देखें →",
    updatingBtn: "अपडेट हो रहा है…",
    backEditBtn: "← वापस संपादित करें",
    receiptTitle: "शिकायत सुरक्षित दर्ज हो गई",
    copyIdLabel: "आईडी कॉपी करें",
    protectedLabel: "सुरक्षित",
    copiedLabel: "कॉपी हो गया",
    statusSubmitted: "दर्ज",
    statusAssigned: "आवंटित",
    statusInProgress: "प्रगति पर",
    statusResolved: "निस्तारित",
    deptLabel: "विभाग",
    slaLabel: "अपेक्षित SLA",
    daysUnit: "दिन",
    pendingReviewSla: "अधिकारी समीक्षाधीन",
    protectedBanner:
      "पहचान सुरक्षित — संवेदनशील मामला केवल अधिकृत अधिकारी के लिए",
    ackTitle: "पंजीकरण पावती",
    submitAnotherBtn: "नई शिकायत दर्ज करें",
    errTooShort: "कृपया कम से कम 5 अक्षरों में शिकायत लिखें।",
    errTrackNotFound: "यह शिकायत आईडी नहीं मिली।",
    errMicDenied: "माइक्रोफ़ोन अनुमति नहीं मिली या उपलब्ध नहीं है।",
  },
  en: {
    modeCitizen: "Citizen",
    modeOfficer: "Officer",
    districtDemo: "Nanded District · Demo",
    step1Label: "1. Describe",
    step2Label: "2. Quick Check",
    step3Label: "3. Receipt",
    describeTitle: "Report a Civic Grievance",
    describeSubtitle: "Type or speak in Marathi, Hindi, or English.",
    complaintPlaceholder:
      "e.g. Main water supply pipeline has been leaking near Kuntur for two days...",
    micIdleLabel: "Record voice complaint",
    micListening: "Listening… (max 30s)",
    micTranscribing: "Transcribing with Sarvam saaras:v4…",
    talukaLabel: "Taluka (optional)",
    localityLabel: "Locality (optional)",
    autoDetectOption: "Auto-detect from text",
    trySampleLabel: "Try sample:",
    saveCheckBtn: "Save & Check Details →",
    savingBtn: "Saving…",
    trackLabel: "Track existing complaint",
    trackPlaceholder: "Enter GRV ID (e.g. 801)",
    trackBtn: "Track",
    savedPillPrefix: "Saved as",
    analyzingMessage: "Running safety gate, policy routing & RAG history…",
    summaryLabel: "Complaint Summary",
    policySummaryLabel: "Verified Policy & Department",
    quickQuestionLabel: "Quick question (optional)",
    quickQuestionPlaceholder: "Add nearby landmark or extra detail…",
    confirmFinalizeBtn: "Confirm & Finalize →",
    updatingBtn: "Updating…",
    backEditBtn: "← Edit text",
    receiptTitle: "Complaint Recorded Safely",
    copyIdLabel: "Copy complaint ID",
    protectedLabel: "Protected",
    copiedLabel: "Copied",
    statusSubmitted: "Submitted",
    statusAssigned: "Assigned",
    statusInProgress: "In Progress",
    statusResolved: "Resolved",
    deptLabel: "Department",
    slaLabel: "Expected SLA",
    daysUnit: "days",
    pendingReviewSla: "Pending human review",
    protectedBanner:
      "Identity Protected — Sensitive intake restricted to authorised human review",
    ackTitle: "Citizen Acknowledgement",
    submitAnotherBtn: "Submit New Grievance",
    errTooShort: "Please enter at least 5 characters describing the issue.",
    errTrackNotFound: "Complaint ID not found.",
    errMicDenied: "Microphone access denied or unavailable in this browser.",
  },
};
