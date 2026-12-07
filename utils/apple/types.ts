export type AppleCalendarDeviceEvent = {
  id: string;
  title: string;
  start: string;
  end: string;
};

export type AppleCalendarPreviewEvent = AppleCalendarDeviceEvent & {
  dateLabel: string;
  timeLabel: string;
  alreadyImported: boolean;
  conflict: boolean;
};

/** One session Bridalync should write into Apple Calendar. */
export type AppleCalendarSyncEvent = {
  key: string;
  title: string;
  notes: string;
  location?: string;
  start: string;
  end: string;
  url: string;
};
