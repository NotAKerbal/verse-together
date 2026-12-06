"use client";

import { useState } from "react";
import styles from "@/app/account/page.module.css";
import { promptInstall, useInstallAvailability } from "@/lib/installPrompt";

export default function InstallAppCard() {
  const availability = useInstallAvailability();
  const [prompting, setPrompting] = useState(false);

  if (availability !== "prompt" && availability !== "ios") return null;

  async function install() {
    setPrompting(true);
    try {
      await promptInstall();
    } finally {
      setPrompting(false);
    }
  }

  return (
    <section className={styles.settingsCard} aria-labelledby="install-app-title">
      <div className={styles.preferences}>
        <div className={styles.cardHeader}>
          <div>
            <h3 id="install-app-title" className={styles.settingTitle}>
              Install app
            </h3>
            <p>
              {availability === "ios"
                ? "Tap Share, then Add to Home Screen."
                : "Open Verse Together from your home screen in its own window."}
            </p>
          </div>
          {availability === "prompt" ? (
            <button
              type="button"
              className="surface-button shrink-0 rounded-full border px-4 py-2 text-sm"
              disabled={prompting}
              onClick={install}
            >
              Install
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
