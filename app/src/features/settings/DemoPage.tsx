import { PlayCircle, Check } from "lucide-react";
import { useApp } from "../../app/AppContext";
import { switchEntry } from "../../app/entry";
import { Page } from "../../components/Page";
import { Button, Card } from "../../components/ui";

/** More -> Demo: open the fictional sample shop any time (e.g. to show it to a customer or try a feature) without touching the real business. */
export function DemoPage() {
  const { t } = useApp();
  return (
    <Page title={t("demoPage.title")} back>
      <div className="stack">
        <Card>
          <div className="stack">
            <h3>{t("welcome.demoTitle")}</h3>
            <p>{t("demoPage.text")}</p>
            <ul className="small muted" style={{ listStyle: "none", padding: 0, display: "grid", gap: 4 }}>
              {["welcome.demoP1", "welcome.demoP2", "welcome.demoP3", "demoPage.p4"].map((k) => <li key={k} className="row" style={{ gap: 6 }}><Check size={14} color="var(--brand)" />{t(k)}</li>)}
            </ul>
            <Button variant="primary" block onClick={() => switchEntry("demo")}><PlayCircle size={18} /> {t("welcome.demoBtn")}</Button>
          </div>
        </Card>
      </div>
    </Page>
  );
}
