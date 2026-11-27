import { DEVICE_IDS, deviceWidth, type DeviceId } from "./devices";
import { UI } from "./strings";
import styles from "./editor.module.css";

export interface DevicePickerProps {
  device: DeviceId;
  onChange: (device: DeviceId) => void;
}

/**
 * Phone, tablet or desktop: a group of toggle buttons (`aria-pressed` says
 * which one is on, and the edge is thicker, so it is not told by colour alone).
 * Plain buttons, so Tab and Enter/Space work and focus stays where it is.
 */
export function DevicePicker({ device, onChange }: DevicePickerProps) {
  return (
    <div
      role="group"
      aria-label={UI.device.group}
      className={styles.deviceGroup}
    >
      {DEVICE_IDS.map((id) => {
        const width = deviceWidth(id);
        return (
          <button
            key={id}
            type="button"
            className={styles.deviceButton}
            aria-pressed={id === device}
            onClick={() => onChange(id)}
          >
            <span>{UI.device[id]}</span>
            <span className={styles.deviceWidth}>
              {width === null ? UI.device.fitsPane : UI.device.widthNote(width)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
