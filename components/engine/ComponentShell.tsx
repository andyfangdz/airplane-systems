"use client";
/**
 * The page around one component simulation (/components/<id>), and the layout it shares with the flight data replays
 * (/fdr/<id>): the picker heading the panel column, the 3D view with a toolbar (the page's toggles, then Reset view),
 * an optional readout over the foot of the view, and the panel. The theme switch sits in the picker's corner.
 * The layout is the engine page's (engine.css).
 */
import { useState, type ReactNode } from "react";
import { componentById } from "@/engines/components";
import { useNarrowLayout } from "@/lib/view";
import { useCollapsed } from "@/lib/panels";
import { Picker, type PickerEntry } from "../Picker";
import { studyGroups } from "../pickerEntries";
import { ModelSizeToggle, ThemeButton } from "../ui/chrome";
import { useScenarioMarks } from "../ui/controls";
import { ModelPanelToggle, StageResetButton, useTheme } from "./chrome";
import { PartInspectionProvider } from "./PartInspector";
import "./engine.css";

export interface ShellParts {
  /** The 3D view (a Canvas, loaded with `next/dynamic` and `ssr: false`). */
  scene: ReactNode;
  /** The view's toggles, grouped before Reset view (chrome.tsx `Toggle`). */
  toolbar?: ReactNode;
  /** Show the reset control when the current view has an orbit camera. */
  showCameraReset?: boolean;
  /** Readouts over the bottom of the view. */
  foot?: ReactNode;
  panel: ReactNode;
}

export function SimulationShell({
  id,
  current,
  kind,
  groups,
  scene,
  toolbar,
  showCameraReset = true,
  foot,
  panel,
}: ShellParts & {
  id: string;
  current: { name: string; sub: string };
  kind: "component" | "replay" | "maneuver";
  groups: { label: string; entries: PickerEntry[]; compact?: boolean }[];
}) {
  const narrow = useNarrowLayout();
  const [reading, setReading] = useState(false);
  const [panelPreference, togglePanel] = useCollapsed("model-details");
  const collapsed = kind === "component" && panelPreference;
  useTheme();
  useScenarioMarks();
  return (
    <PartInspectionProvider key={id}>
      <div
        className={`eng-app component-app${kind === "component" ? " model-study" : ""}${reading ? " reading-space" : ""}`}
        data-panel-collapsed={collapsed || undefined}
      >
        <title>{`${current.name} · Airplane Systems`}</title>
        <div className="brand eng-brand">
          <Picker current={{ name: current.name, sub: current.sub }} kind={kind} groups={groups} />
          <ThemeButton />
        </div>
        <main className="stage eng-stage" id="component-model-view">
          <div className="eng-view">
            {scene}
            <div className="toolbar">
              {toolbar && (
                <div className="tb-group" role="group" aria-label="View">
                  {toolbar}
                </div>
              )}
              {showCameraReset && <StageResetButton />}
            </div>
            {kind === "component" && <ModelPanelToggle collapsed={collapsed} toggle={togglePanel} />}
            {narrow && !collapsed && (
              <ModelSizeToggle
                collapsed={reading}
                controls="component-model-view"
                onClick={() => setReading(!reading)}
              />
            )}
          </div>
        </main>
        {foot && <div className="eng-foot">{foot}</div>}
        <aside id={kind === "component" ? "model-details" : undefined} className="panel" hidden={collapsed}>
          {panel}
        </aside>
      </div>
    </PartInspectionProvider>
  );
}

export function ComponentShell({ id, ...parts }: ShellParts & { id: string }) {
  return (
    <SimulationShell
      id={id}
      current={componentById(id)!}
      kind="component"
      groups={studyGroups({ component: id })}
      {...parts}
    />
  );
}
