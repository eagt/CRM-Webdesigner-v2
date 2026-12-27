import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DEVICE_IDS, deviceWidth, type DeviceId } from "./devices";
import { TOGGLE } from "./editor-ui";
import { UI } from "./strings";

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
      className="flex flex-wrap gap-2"
    >
      {DEVICE_IDS.map((id) => {
        const width = deviceWidth(id);
        return (
          <Button
            key={id}
            type="button"
            variant="outline"
            className={cn(TOGGLE)}
            aria-pressed={id === device}
            onClick={() => onChange(id)}
          >
            <span>{UI.device[id]}</span>
            <span
              data-meta
              className="text-sm font-normal text-muted-foreground"
            >
              {width === null ? UI.device.fitsPane : UI.device.widthNote(width)}
            </span>
          </Button>
        );
      })}
    </div>
  );
}
