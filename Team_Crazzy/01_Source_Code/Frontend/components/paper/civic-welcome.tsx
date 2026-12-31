import { Welcome } from "./welcome";
import type { Copy } from "../resolution/model";
import type { UiLang } from "@/lib/i18n/ui-labels";

export function CivicWelcome({lang,t,demo=false,training=false,start}:{
  lang:UiLang; t:Copy; demo?:boolean; training?:boolean;
  start:(choice:"voice"|"edit"|"track")=>void;
}){
  return <Welcome lang={lang} training={training} start={start}
    district={demo?t("Nanded district · Training","नांदेड़ ज़िला · प्रशिक्षण","नांदेड जिल्हा · प्रशिक्षण"):
      t("Nanded district","नांदेड़ जिला","नांदेड जिल्हा")}
        labels={[
          t("Describe", "विवरण", "वर्णन"),
          t("Check your report", "शिकायत जाँचें", "तक्रार तपासा"),
          t("Track progress", "प्रगति देखें", "प्रगती पहा"),
        ]}
        intro={t(
          "Tell us what’s wrong in your language. Follow your report in My Cases.",
          "अपनी भाषा में समस्या दर्ज करें और प्रगति देखें।",
          "तुमच्या भाषेत समस्या नोंदवा आणि प्रगती पाहा.",
        )}
  />;
}
