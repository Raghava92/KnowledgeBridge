import type { ComponentProps } from 'react';
import { forwardRef, useContext } from 'react';
import type { FluentIcon } from '@fluentui/react-icons';
import { IconSetContext } from './iconSet';
import {
  Add20Regular as FluentAdd20Regular,
  Alert20Filled as FluentAlert20Filled,
  Alert20Regular as FluentAlert20Regular,
  AlertOff20Regular as FluentAlertOff20Regular,
  AlertOn20Regular as FluentAlertOn20Regular,
  AlignSpaceEvenlyVertical20Regular as FluentAlignSpaceEvenlyVertical20Regular,
  Apps20Regular as FluentApps20Regular,
  ArrowClockwise20Regular as FluentArrowClockwise20Regular,
  ArrowDown20Regular as FluentArrowDown20Regular,
  ArrowDownload20Regular as FluentArrowDownload20Regular,
  ArrowExpand20Regular as FluentArrowExpand20Regular,
  ArrowExportRtl20Regular as FluentArrowExportRtl20Regular,
  ArrowLeft20Regular as FluentArrowLeft20Regular,
  ArrowRedo20Regular as FluentArrowRedo20Regular,
  ArrowReset20Regular as FluentArrowReset20Regular,
  ArrowRight20Regular as FluentArrowRight20Regular,
  ArrowSync20Regular as FluentArrowSync20Regular,
  ArrowUndo20Regular as FluentArrowUndo20Regular,
  ArrowUp20Regular as FluentArrowUp20Regular,
  ArrowUpRight16Regular as FluentArrowUpRight16Regular,
  ArrowUpRight20Regular as FluentArrowUpRight20Regular,
  ArrowUpload20Regular as FluentArrowUpload20Regular,
  Blur20Regular as FluentBlur20Regular,
  BookAdd20Regular as FluentBookAdd20Regular,
  BookOpen20Regular as FluentBookOpen20Regular,
  BookQuestionMark20Regular as FluentBookQuestionMark20Regular,
  Bookmark20Filled as FluentBookmark20Filled,
  Bookmark20Regular as FluentBookmark20Regular,
  Bot20Regular as FluentBot20Regular,
  BotSparkle20Regular as FluentBotSparkle20Regular,
  Braces20Regular as FluentBraces20Regular,
  BrainCircuit20Regular as FluentBrainCircuit20Regular,
  Briefcase20Regular as FluentBriefcase20Regular,
  Building20Regular as FluentBuilding20Regular,
  Calendar20Regular as FluentCalendar20Regular,
  CalendarClock20Regular as FluentCalendarClock20Regular,
  CalendarLtr20Regular as FluentCalendarLtr20Regular,
  ChartMultiple20Regular as FluentChartMultiple20Regular,
  Chat20Filled as FluentChat20Filled,
  Chat20Regular as FluentChat20Regular,
  Checkmark12Filled as FluentCheckmark12Filled,
  Checkmark16Filled as FluentCheckmark16Filled,
  Checkmark20Regular as FluentCheckmark20Regular,
  CheckmarkCircle16Regular as FluentCheckmarkCircle16Regular,
  CheckmarkCircle20Filled as FluentCheckmarkCircle20Filled,
  ChevronDown16Filled as FluentChevronDown16Filled,
  ChevronDown16Regular as FluentChevronDown16Regular,
  ChevronDown20Regular as FluentChevronDown20Regular,
  ChevronLeft20Regular as FluentChevronLeft20Regular,
  ChevronRight16Regular as FluentChevronRight16Regular,
  ChevronRight20Regular as FluentChevronRight20Regular,
  ChevronUp16Regular as FluentChevronUp16Regular,
  Clipboard20Regular as FluentClipboard20Regular,
  ClipboardTextLtr20Regular as FluentClipboardTextLtr20Regular,
  Clock20Regular as FluentClock20Regular,
  Cloud20Regular as FluentCloud20Regular,
  CloudArrowDown20Regular as FluentCloudArrowDown20Regular,
  Code20Regular as FluentCode20Regular,
  CodeBlock20Regular as FluentCodeBlock20Regular,
  Collections20Regular as FluentCollections20Regular,
  Color20Regular as FluentColor20Regular,
  Library20Regular as FluentLibrary20Regular,
  Subtract20Regular as FluentSubtract20Regular,
  Copy20Regular as FluentCopy20Regular,
  Database20Regular as FluentDatabase20Regular,
  Delete16Regular as FluentDelete16Regular,
  Delete20Regular as FluentDelete20Regular,
  Desktop20Regular as FluentDesktop20Regular,
  Dismiss12Regular as FluentDismiss12Regular,
  Dismiss16Regular as FluentDismiss16Regular,
  Dismiss20Regular as FluentDismiss20Regular,
  Document20Regular as FluentDocument20Regular,
  DocumentAdd20Regular as FluentDocumentAdd20Regular,
  DocumentArrowUp20Regular as FluentDocumentArrowUp20Regular,
  DocumentBulletList20Regular as FluentDocumentBulletList20Regular,
  DocumentDismiss20Regular as FluentDocumentDismiss20Regular,
  DocumentSearch20Regular as FluentDocumentSearch20Regular,
  DocumentText20Filled as FluentDocumentText20Filled,
  DocumentText20Regular as FluentDocumentText20Regular,
  Edit20Regular as FluentEdit20Regular,
  Emoji20Regular as FluentEmoji20Regular,
  ErrorCircle20Regular as FluentErrorCircle20Regular,
  Eye20Regular as FluentEye20Regular,
  EyeOff20Regular as FluentEyeOff20Regular,
  Fingerprint20Regular as FluentFingerprint20Regular,
  Flag20Regular as FluentFlag20Regular,
  Flash20Filled as FluentFlash20Filled,
  Flash20Regular as FluentFlash20Regular,
  Flow20Regular as FluentFlow20Regular,
  Folder20Regular as FluentFolder20Regular,
  Folder24Regular as FluentFolder24Regular,
  FolderAdd20Regular as FluentFolderAdd20Regular,
  FolderArrowRight20Regular as FluentFolderArrowRight20Regular,
  FolderArrowUp20Regular as FluentFolderArrowUp20Regular,
  FullScreenMinimize24Regular as FluentFullScreenMinimize24Regular,
  Gauge20Regular as FluentGauge20Regular,
  Globe20Regular as FluentGlobe20Regular,
  GridDots20Regular as FluentGridDots20Regular,
  Highlight20Regular as FluentHighlight20Regular,
  History20Regular as FluentHistory20Regular,
  Image20Regular as FluentImage20Regular,
  Info20Regular as FluentInfo20Regular,
  Key20Filled as FluentKey20Filled,
  Key20Regular as FluentKey20Regular,
  Keyboard20Regular as FluentKeyboard20Regular,
  Laptop20Regular as FluentLaptop20Regular,
  Lightbulb20Regular as FluentLightbulb20Regular,
  LineHorizontal120Regular as FluentLineHorizontal120Regular,
  Link20Regular as FluentLink20Regular,
  LockClosed20Filled as FluentLockClosed20Filled,
  LockClosed20Regular as FluentLockClosed20Regular,
  LockOpen20Regular as FluentLockOpen20Regular,
  Mail20Regular as FluentMail20Regular,
  Merge20Regular as FluentMerge20Regular,
  Mic20Regular as FluentMic20Regular,
  MicSparkle20Regular as FluentMicSparkle20Regular,
  Money20Regular as FluentMoney20Regular,
  Navigation20Regular as FluentNavigation20Regular,
  NoteAdd20Regular as FluentNoteAdd20Regular,
  Notebook20Regular as FluentNotebook20Regular,
  NumberSymbol16Regular as FluentNumberSymbol16Regular,
  Open20Regular as FluentOpen20Regular,
  Options20Regular as FluentOptions20Regular,
  Options24Regular as FluentOptions24Regular,
  PanelLeftContract20Regular as FluentPanelLeftContract20Regular,
  PanelLeftExpand20Regular as FluentPanelLeftExpand20Regular,
  Password20Regular as FluentPassword20Regular,
  People20Filled as FluentPeople20Filled,
  People20Regular as FluentPeople20Regular,
  PeopleTeam20Regular as FluentPeopleTeam20Regular,
  Person20Regular as FluentPerson20Regular,
  Pause20Regular as FluentPause20Regular,
  Phone20Regular as FluentPhone20Regular,
  Play20Regular as FluentPlay20Regular,
  PlugConnected20Regular as FluentPlugConnected20Regular,
  PlugDisconnected20Regular as FluentPlugDisconnected20Regular,
  Print20Regular as FluentPrint20Regular,
  Pulse20Regular as FluentPulse20Regular,
  PuzzlePiece20Regular as FluentPuzzlePiece20Regular,
  QrCode20Regular as FluentQrCode20Regular,
  QuestionCircle20Regular as FluentQuestionCircle20Regular,
  Resize20Regular as FluentResize20Regular,
  Rocket20Regular as FluentRocket20Regular,
  Search16Regular as FluentSearch16Regular,
  Search20Filled as FluentSearch20Filled,
  Search20Regular as FluentSearch20Regular,
  Server20Regular as FluentServer20Regular,
  Settings20Regular as FluentSettings20Regular,
  Shield20Filled as FluentShield20Filled,
  Shield20Regular as FluentShield20Regular,
  ShieldCheckmark20Regular as FluentShieldCheckmark20Regular,
  ShieldKeyhole20Filled as FluentShieldKeyhole20Filled,
  ShieldKeyhole20Regular as FluentShieldKeyhole20Regular,
  ShieldLock20Regular as FluentShieldLock20Regular,
  SignOut20Regular as FluentSignOut20Regular,
  Sparkle20Filled as FluentSparkle20Filled,
  Sparkle20Regular as FluentSparkle20Regular,
  Star20Regular as FluentStar20Regular,
  Stop20Regular as FluentStop20Regular,
  Table20Regular as FluentTable20Regular,
  Tablet20Regular as FluentTablet20Regular,
  Tag20Regular as FluentTag20Regular,
  Timer20Regular as FluentTimer20Regular,
  TaskListLtr20Regular as FluentTaskListLtr20Regular,
  TaskListSquareLtr20Regular as FluentTaskListSquareLtr20Regular,
  TextAlignCenter20Regular as FluentTextAlignCenter20Regular,
  TextAlignLeft20Regular as FluentTextAlignLeft20Regular,
  TextAlignRight20Regular as FluentTextAlignRight20Regular,
  TextBold20Regular as FluentTextBold20Regular,
  TextBulletListDismiss20Regular as FluentTextBulletListDismiss20Regular,
  TextBulletListLtr20Regular as FluentTextBulletListLtr20Regular,
  TextDensity20Regular as FluentTextDensity20Regular,
  TextFont20Regular as FluentTextFont20Regular,
  TextItalic20Regular as FluentTextItalic20Regular,
  TextNumberListLtr20Regular as FluentTextNumberListLtr20Regular,
  TextQuote20Regular as FluentTextQuote20Regular,
  TextStrikethrough20Regular as FluentTextStrikethrough20Regular,
  TextUnderline20Regular as FluentTextUnderline20Regular,
  ThumbDislike20Filled as FluentThumbDislike20Filled,
  ThumbDislike20Regular as FluentThumbDislike20Regular,
  ThumbLike20Filled as FluentThumbLike20Filled,
  ThumbLike20Regular as FluentThumbLike20Regular,
  Video20Regular as FluentVideo20Regular,
  Warning16Regular as FluentWarning16Regular,
  WeatherMoon20Filled as FluentWeatherMoon20Filled,
  WeatherSunny20Filled as FluentWeatherSunny20Filled,
  Wrench20Regular as FluentWrench20Regular,
} from '@fluentui/react-icons';

type IconName = keyof NonNullable<React.ContextType<typeof IconSetContext>>;

function themedIcon(Original: FluentIcon, name: IconName) {
  const size = Number(name.match(/\d+/)?.[0] ?? 20);
  const useOutline = /^(Checkmark\d|Chevron)/.test(name);
  const defaultFill = name.endsWith('Filled');
  return forwardRef<SVGSVGElement, ComponentProps<FluentIcon>>(function ThemedIcon(props, ref) {
    const Alternative = useContext(IconSetContext)?.[name];
    if (!Alternative) return <Original {...props} ref={ref} />;
    const { filled, primaryFill, color, title, ...svg } = props;
    const ink = primaryFill || color;
    const useFill = !useOutline && (filled || defaultFill);
    return (
      <Alternative
        size={size}
        {...svg}
        ref={ref}
        weight={useFill ? 'fill' : 'regular'}
        {...(ink ? { color: ink } : {})}
        {...(title ? { alt: title } : {})}
      />
    );
  });
}

export const Add20Regular = /* @__PURE__ */ themedIcon(FluentAdd20Regular, 'Add20Regular');
export const Alert20Filled = /* @__PURE__ */ themedIcon(FluentAlert20Filled, 'Alert20Filled');
export const Alert20Regular = /* @__PURE__ */ themedIcon(FluentAlert20Regular, 'Alert20Regular');
export const AlertOff20Regular = /* @__PURE__ */ themedIcon(
  FluentAlertOff20Regular,
  'AlertOff20Regular',
);
export const AlertOn20Regular = /* @__PURE__ */ themedIcon(
  FluentAlertOn20Regular,
  'AlertOn20Regular',
);
export const AlignSpaceEvenlyVertical20Regular = /* @__PURE__ */ themedIcon(
  FluentAlignSpaceEvenlyVertical20Regular,
  'AlignSpaceEvenlyVertical20Regular',
);
export const Apps20Regular = /* @__PURE__ */ themedIcon(FluentApps20Regular, 'Apps20Regular');
export const ArrowClockwise20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowClockwise20Regular,
  'ArrowClockwise20Regular',
);
export const ArrowDown20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowDown20Regular,
  'ArrowDown20Regular',
);
export const ArrowDownload20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowDownload20Regular,
  'ArrowDownload20Regular',
);
export const ArrowExpand20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowExpand20Regular,
  'ArrowExpand20Regular',
);
export const ArrowExportRtl20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowExportRtl20Regular,
  'ArrowExportRtl20Regular',
);
export const ArrowLeft20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowLeft20Regular,
  'ArrowLeft20Regular',
);
export const ArrowRedo20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowRedo20Regular,
  'ArrowRedo20Regular',
);
export const ArrowReset20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowReset20Regular,
  'ArrowReset20Regular',
);
export const ArrowRight20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowRight20Regular,
  'ArrowRight20Regular',
);
export const ArrowSync20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowSync20Regular,
  'ArrowSync20Regular',
);
export const ArrowUndo20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowUndo20Regular,
  'ArrowUndo20Regular',
);
export const ArrowUp20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowUp20Regular,
  'ArrowUp20Regular',
);
export const ArrowUpRight16Regular = /* @__PURE__ */ themedIcon(
  FluentArrowUpRight16Regular,
  'ArrowUpRight16Regular',
);
export const ArrowUpRight20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowUpRight20Regular,
  'ArrowUpRight20Regular',
);
export const ArrowUpload20Regular = /* @__PURE__ */ themedIcon(
  FluentArrowUpload20Regular,
  'ArrowUpload20Regular',
);
export const Blur20Regular = /* @__PURE__ */ themedIcon(FluentBlur20Regular, 'Blur20Regular');
export const BookAdd20Regular = /* @__PURE__ */ themedIcon(
  FluentBookAdd20Regular,
  'BookAdd20Regular',
);
export const BookOpen20Regular = /* @__PURE__ */ themedIcon(
  FluentBookOpen20Regular,
  'BookOpen20Regular',
);
export const BookQuestionMark20Regular = /* @__PURE__ */ themedIcon(
  FluentBookQuestionMark20Regular,
  'BookQuestionMark20Regular',
);
export const Bookmark20Filled = /* @__PURE__ */ themedIcon(
  FluentBookmark20Filled,
  'Bookmark20Filled',
);
export const Bookmark20Regular = /* @__PURE__ */ themedIcon(
  FluentBookmark20Regular,
  'Bookmark20Regular',
);
export const Bot20Regular = /* @__PURE__ */ themedIcon(FluentBot20Regular, 'Bot20Regular');
export const BotSparkle20Regular = /* @__PURE__ */ themedIcon(
  FluentBotSparkle20Regular,
  'BotSparkle20Regular',
);
export const Braces20Regular = /* @__PURE__ */ themedIcon(FluentBraces20Regular, 'Braces20Regular');
export const BrainCircuit20Regular = /* @__PURE__ */ themedIcon(
  FluentBrainCircuit20Regular,
  'BrainCircuit20Regular',
);
export const Briefcase20Regular = /* @__PURE__ */ themedIcon(
  FluentBriefcase20Regular,
  'Briefcase20Regular',
);
export const Building20Regular = /* @__PURE__ */ themedIcon(
  FluentBuilding20Regular,
  'Building20Regular',
);
export const Calendar20Regular = /* @__PURE__ */ themedIcon(
  FluentCalendar20Regular,
  'Calendar20Regular',
);
export const CalendarClock20Regular = /* @__PURE__ */ themedIcon(
  FluentCalendarClock20Regular,
  'CalendarClock20Regular',
);
export const CalendarLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentCalendarLtr20Regular,
  'CalendarLtr20Regular',
);
export const ChartMultiple20Regular = /* @__PURE__ */ themedIcon(
  FluentChartMultiple20Regular,
  'ChartMultiple20Regular',
);
export const Chat20Filled = /* @__PURE__ */ themedIcon(FluentChat20Filled, 'Chat20Filled');
export const Chat20Regular = /* @__PURE__ */ themedIcon(FluentChat20Regular, 'Chat20Regular');
export const Checkmark12Filled = /* @__PURE__ */ themedIcon(
  FluentCheckmark12Filled,
  'Checkmark12Filled',
);
export const Checkmark16Filled = /* @__PURE__ */ themedIcon(
  FluentCheckmark16Filled,
  'Checkmark16Filled',
);
export const Checkmark20Regular = /* @__PURE__ */ themedIcon(
  FluentCheckmark20Regular,
  'Checkmark20Regular',
);
export const CheckmarkCircle16Regular = /* @__PURE__ */ themedIcon(
  FluentCheckmarkCircle16Regular,
  'CheckmarkCircle16Regular',
);
export const CheckmarkCircle20Filled = /* @__PURE__ */ themedIcon(
  FluentCheckmarkCircle20Filled,
  'CheckmarkCircle20Filled',
);
export const ChevronDown16Filled = /* @__PURE__ */ themedIcon(
  FluentChevronDown16Filled,
  'ChevronDown16Filled',
);
export const ChevronDown16Regular = /* @__PURE__ */ themedIcon(
  FluentChevronDown16Regular,
  'ChevronDown16Regular',
);
export const ChevronDown20Regular = /* @__PURE__ */ themedIcon(
  FluentChevronDown20Regular,
  'ChevronDown20Regular',
);
export const ChevronLeft20Regular = /* @__PURE__ */ themedIcon(
  FluentChevronLeft20Regular,
  'ChevronLeft20Regular',
);
export const ChevronRight16Regular = /* @__PURE__ */ themedIcon(
  FluentChevronRight16Regular,
  'ChevronRight16Regular',
);
export const ChevronRight20Regular = /* @__PURE__ */ themedIcon(
  FluentChevronRight20Regular,
  'ChevronRight20Regular',
);
export const ChevronUp16Regular = /* @__PURE__ */ themedIcon(
  FluentChevronUp16Regular,
  'ChevronUp16Regular',
);
export const Clipboard20Regular = /* @__PURE__ */ themedIcon(
  FluentClipboard20Regular,
  'Clipboard20Regular',
);
export const ClipboardTextLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentClipboardTextLtr20Regular,
  'ClipboardTextLtr20Regular',
);
export const Clock20Regular = /* @__PURE__ */ themedIcon(FluentClock20Regular, 'Clock20Regular');
export const Cloud20Regular = /* @__PURE__ */ themedIcon(FluentCloud20Regular, 'Cloud20Regular');
export const CloudArrowDown20Regular = /* @__PURE__ */ themedIcon(
  FluentCloudArrowDown20Regular,
  'CloudArrowDown20Regular',
);
export const Code20Regular = /* @__PURE__ */ themedIcon(FluentCode20Regular, 'Code20Regular');
export const CodeBlock20Regular = /* @__PURE__ */ themedIcon(
  FluentCodeBlock20Regular,
  'CodeBlock20Regular',
);
export const Collections20Regular = /* @__PURE__ */ themedIcon(
  FluentCollections20Regular,
  'Collections20Regular',
);
export const Color20Regular = /* @__PURE__ */ themedIcon(FluentColor20Regular, 'Color20Regular');
export const Library20Regular = /* @__PURE__ */ themedIcon(
  FluentLibrary20Regular,
  'Library20Regular',
);
export const Subtract20Regular = /* @__PURE__ */ themedIcon(
  FluentSubtract20Regular,
  'Subtract20Regular',
);
export const Copy20Regular = /* @__PURE__ */ themedIcon(FluentCopy20Regular, 'Copy20Regular');
export const Database20Regular = /* @__PURE__ */ themedIcon(
  FluentDatabase20Regular,
  'Database20Regular',
);
export const Delete16Regular = /* @__PURE__ */ themedIcon(FluentDelete16Regular, 'Delete16Regular');
export const Delete20Regular = /* @__PURE__ */ themedIcon(FluentDelete20Regular, 'Delete20Regular');
export const Desktop20Regular = /* @__PURE__ */ themedIcon(
  FluentDesktop20Regular,
  'Desktop20Regular',
);
export const Dismiss12Regular = /* @__PURE__ */ themedIcon(
  FluentDismiss12Regular,
  'Dismiss12Regular',
);
export const Dismiss16Regular = /* @__PURE__ */ themedIcon(
  FluentDismiss16Regular,
  'Dismiss16Regular',
);
export const Dismiss20Regular = /* @__PURE__ */ themedIcon(
  FluentDismiss20Regular,
  'Dismiss20Regular',
);
export const Document20Regular = /* @__PURE__ */ themedIcon(
  FluentDocument20Regular,
  'Document20Regular',
);
export const DocumentAdd20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentAdd20Regular,
  'DocumentAdd20Regular',
);
export const DocumentArrowUp20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentArrowUp20Regular,
  'DocumentArrowUp20Regular',
);
export const DocumentBulletList20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentBulletList20Regular,
  'DocumentBulletList20Regular',
);
export const DocumentDismiss20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentDismiss20Regular,
  'DocumentDismiss20Regular',
);
export const DocumentSearch20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentSearch20Regular,
  'DocumentSearch20Regular',
);
export const DocumentText20Filled = /* @__PURE__ */ themedIcon(
  FluentDocumentText20Filled,
  'DocumentText20Filled',
);
export const DocumentText20Regular = /* @__PURE__ */ themedIcon(
  FluentDocumentText20Regular,
  'DocumentText20Regular',
);
export const Edit20Regular = /* @__PURE__ */ themedIcon(FluentEdit20Regular, 'Edit20Regular');
export const Emoji20Regular = /* @__PURE__ */ themedIcon(FluentEmoji20Regular, 'Emoji20Regular');
export const ErrorCircle20Regular = /* @__PURE__ */ themedIcon(
  FluentErrorCircle20Regular,
  'ErrorCircle20Regular',
);
export const Eye20Regular = /* @__PURE__ */ themedIcon(FluentEye20Regular, 'Eye20Regular');
export const EyeOff20Regular = /* @__PURE__ */ themedIcon(FluentEyeOff20Regular, 'EyeOff20Regular');
export const Fingerprint20Regular = /* @__PURE__ */ themedIcon(
  FluentFingerprint20Regular,
  'Fingerprint20Regular',
);
export const Flag20Regular = /* @__PURE__ */ themedIcon(FluentFlag20Regular, 'Flag20Regular');
export const Flash20Filled = /* @__PURE__ */ themedIcon(FluentFlash20Filled, 'Flash20Filled');
export const Flash20Regular = /* @__PURE__ */ themedIcon(FluentFlash20Regular, 'Flash20Regular');
export const Flow20Regular = /* @__PURE__ */ themedIcon(FluentFlow20Regular, 'Flow20Regular');
export const Folder20Regular = /* @__PURE__ */ themedIcon(FluentFolder20Regular, 'Folder20Regular');
export const Folder24Regular = /* @__PURE__ */ themedIcon(FluentFolder24Regular, 'Folder24Regular');
export const FolderAdd20Regular = /* @__PURE__ */ themedIcon(
  FluentFolderAdd20Regular,
  'FolderAdd20Regular',
);
export const FolderArrowRight20Regular = /* @__PURE__ */ themedIcon(
  FluentFolderArrowRight20Regular,
  'FolderArrowRight20Regular',
);
export const FolderArrowUp20Regular = /* @__PURE__ */ themedIcon(
  FluentFolderArrowUp20Regular,
  'FolderArrowUp20Regular',
);
export const FullScreenMinimize24Regular = /* @__PURE__ */ themedIcon(
  FluentFullScreenMinimize24Regular,
  'FullScreenMinimize24Regular',
);
export const Gauge20Regular = /* @__PURE__ */ themedIcon(FluentGauge20Regular, 'Gauge20Regular');
export const Globe20Regular = /* @__PURE__ */ themedIcon(FluentGlobe20Regular, 'Globe20Regular');
export const GridDots20Regular = /* @__PURE__ */ themedIcon(
  FluentGridDots20Regular,
  'GridDots20Regular',
);
export const Highlight20Regular = /* @__PURE__ */ themedIcon(
  FluentHighlight20Regular,
  'Highlight20Regular',
);
export const History20Regular = /* @__PURE__ */ themedIcon(
  FluentHistory20Regular,
  'History20Regular',
);
export const Image20Regular = /* @__PURE__ */ themedIcon(FluentImage20Regular, 'Image20Regular');
export const Info20Regular = /* @__PURE__ */ themedIcon(FluentInfo20Regular, 'Info20Regular');
export const Key20Filled = /* @__PURE__ */ themedIcon(FluentKey20Filled, 'Key20Filled');
export const Key20Regular = /* @__PURE__ */ themedIcon(FluentKey20Regular, 'Key20Regular');
export const Keyboard20Regular = /* @__PURE__ */ themedIcon(
  FluentKeyboard20Regular,
  'Keyboard20Regular',
);
export const Laptop20Regular = /* @__PURE__ */ themedIcon(FluentLaptop20Regular, 'Laptop20Regular');
export const Lightbulb20Regular = /* @__PURE__ */ themedIcon(
  FluentLightbulb20Regular,
  'Lightbulb20Regular',
);
export const LineHorizontal120Regular = /* @__PURE__ */ themedIcon(
  FluentLineHorizontal120Regular,
  'LineHorizontal120Regular',
);
export const Link20Regular = /* @__PURE__ */ themedIcon(FluentLink20Regular, 'Link20Regular');
export const LockClosed20Filled = /* @__PURE__ */ themedIcon(
  FluentLockClosed20Filled,
  'LockClosed20Filled',
);
export const LockClosed20Regular = /* @__PURE__ */ themedIcon(
  FluentLockClosed20Regular,
  'LockClosed20Regular',
);
export const LockOpen20Regular = /* @__PURE__ */ themedIcon(
  FluentLockOpen20Regular,
  'LockOpen20Regular',
);
export const Mail20Regular = /* @__PURE__ */ themedIcon(FluentMail20Regular, 'Mail20Regular');
export const Merge20Regular = /* @__PURE__ */ themedIcon(FluentMerge20Regular, 'Merge20Regular');
export const Mic20Regular = /* @__PURE__ */ themedIcon(FluentMic20Regular, 'Mic20Regular');
export const MicSparkle20Regular = /* @__PURE__ */ themedIcon(
  FluentMicSparkle20Regular,
  'MicSparkle20Regular',
);
export const Money20Regular = /* @__PURE__ */ themedIcon(FluentMoney20Regular, 'Money20Regular');
export const Navigation20Regular = /* @__PURE__ */ themedIcon(
  FluentNavigation20Regular,
  'Navigation20Regular',
);
export const NoteAdd20Regular = /* @__PURE__ */ themedIcon(
  FluentNoteAdd20Regular,
  'NoteAdd20Regular',
);
export const Notebook20Regular = /* @__PURE__ */ themedIcon(
  FluentNotebook20Regular,
  'Notebook20Regular',
);
export const NumberSymbol16Regular = /* @__PURE__ */ themedIcon(
  FluentNumberSymbol16Regular,
  'NumberSymbol16Regular',
);
export const Open20Regular = /* @__PURE__ */ themedIcon(FluentOpen20Regular, 'Open20Regular');
export const Options20Regular = /* @__PURE__ */ themedIcon(
  FluentOptions20Regular,
  'Options20Regular',
);
export const Options24Regular = /* @__PURE__ */ themedIcon(
  FluentOptions24Regular,
  'Options24Regular',
);
export const PanelLeftContract20Regular = /* @__PURE__ */ themedIcon(
  FluentPanelLeftContract20Regular,
  'PanelLeftContract20Regular',
);
export const PanelLeftExpand20Regular = /* @__PURE__ */ themedIcon(
  FluentPanelLeftExpand20Regular,
  'PanelLeftExpand20Regular',
);
export const Password20Regular = /* @__PURE__ */ themedIcon(
  FluentPassword20Regular,
  'Password20Regular',
);
export const People20Filled = /* @__PURE__ */ themedIcon(FluentPeople20Filled, 'People20Filled');
export const People20Regular = /* @__PURE__ */ themedIcon(FluentPeople20Regular, 'People20Regular');
export const PeopleTeam20Regular = /* @__PURE__ */ themedIcon(
  FluentPeopleTeam20Regular,
  'PeopleTeam20Regular',
);
export const Person20Regular = /* @__PURE__ */ themedIcon(FluentPerson20Regular, 'Person20Regular');
export const Phone20Regular = /* @__PURE__ */ themedIcon(FluentPhone20Regular, 'Phone20Regular');
export const PlugConnected20Regular = /* @__PURE__ */ themedIcon(
  FluentPlugConnected20Regular,
  'PlugConnected20Regular',
);
export const PlugDisconnected20Regular = /* @__PURE__ */ themedIcon(
  FluentPlugDisconnected20Regular,
  'PlugDisconnected20Regular',
);
/** Pause (Fluent, or the Phosphor icon when that set is chosen); used to pause a transcription. */
export const Pause20Regular = /* @__PURE__ */ themedIcon(FluentPause20Regular, 'Pause20Regular');
/** Play (Fluent, or the Phosphor icon when that set is chosen); used to resume a transcription. */
export const Play20Regular = /* @__PURE__ */ themedIcon(FluentPlay20Regular, 'Play20Regular');
export const Print20Regular = /* @__PURE__ */ themedIcon(FluentPrint20Regular, 'Print20Regular');
export const Pulse20Regular = /* @__PURE__ */ themedIcon(FluentPulse20Regular, 'Pulse20Regular');
export const PuzzlePiece20Regular = /* @__PURE__ */ themedIcon(
  FluentPuzzlePiece20Regular,
  'PuzzlePiece20Regular',
);
export const QrCode20Regular = /* @__PURE__ */ themedIcon(FluentQrCode20Regular, 'QrCode20Regular');
export const QuestionCircle20Regular = /* @__PURE__ */ themedIcon(
  FluentQuestionCircle20Regular,
  'QuestionCircle20Regular',
);
export const Resize20Regular = /* @__PURE__ */ themedIcon(FluentResize20Regular, 'Resize20Regular');
export const Rocket20Regular = /* @__PURE__ */ themedIcon(FluentRocket20Regular, 'Rocket20Regular');
export const Search16Regular = /* @__PURE__ */ themedIcon(FluentSearch16Regular, 'Search16Regular');
export const Search20Filled = /* @__PURE__ */ themedIcon(FluentSearch20Filled, 'Search20Filled');
export const Search20Regular = /* @__PURE__ */ themedIcon(FluentSearch20Regular, 'Search20Regular');
export const Server20Regular = /* @__PURE__ */ themedIcon(FluentServer20Regular, 'Server20Regular');
export const Settings20Regular = /* @__PURE__ */ themedIcon(
  FluentSettings20Regular,
  'Settings20Regular',
);
export const Shield20Filled = /* @__PURE__ */ themedIcon(FluentShield20Filled, 'Shield20Filled');
export const Shield20Regular = /* @__PURE__ */ themedIcon(FluentShield20Regular, 'Shield20Regular');
export const ShieldCheckmark20Regular = /* @__PURE__ */ themedIcon(
  FluentShieldCheckmark20Regular,
  'ShieldCheckmark20Regular',
);
export const ShieldKeyhole20Filled = /* @__PURE__ */ themedIcon(
  FluentShieldKeyhole20Filled,
  'ShieldKeyhole20Filled',
);
export const ShieldKeyhole20Regular = /* @__PURE__ */ themedIcon(
  FluentShieldKeyhole20Regular,
  'ShieldKeyhole20Regular',
);
export const ShieldLock20Regular = /* @__PURE__ */ themedIcon(
  FluentShieldLock20Regular,
  'ShieldLock20Regular',
);
export const SignOut20Regular = /* @__PURE__ */ themedIcon(
  FluentSignOut20Regular,
  'SignOut20Regular',
);
export const Sparkle20Filled = /* @__PURE__ */ themedIcon(FluentSparkle20Filled, 'Sparkle20Filled');
export const Sparkle20Regular = /* @__PURE__ */ themedIcon(
  FluentSparkle20Regular,
  'Sparkle20Regular',
);
export const Star20Regular = /* @__PURE__ */ themedIcon(FluentStar20Regular, 'Star20Regular');
export const Stop20Regular = /* @__PURE__ */ themedIcon(FluentStop20Regular, 'Stop20Regular');
export const Table20Regular = /* @__PURE__ */ themedIcon(FluentTable20Regular, 'Table20Regular');
export const Tablet20Regular = /* @__PURE__ */ themedIcon(FluentTablet20Regular, 'Tablet20Regular');
/** Timer (Fluent, or the Phosphor icon when that set is chosen); used for elapsed transcription time. */
export const Timer20Regular = /* @__PURE__ */ themedIcon(FluentTimer20Regular, 'Timer20Regular');
export const Tag20Regular = /* @__PURE__ */ themedIcon(FluentTag20Regular, 'Tag20Regular');
export const TaskListLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentTaskListLtr20Regular,
  'TaskListLtr20Regular',
);
export const TaskListSquareLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentTaskListSquareLtr20Regular,
  'TaskListSquareLtr20Regular',
);
export const TextAlignCenter20Regular = /* @__PURE__ */ themedIcon(
  FluentTextAlignCenter20Regular,
  'TextAlignCenter20Regular',
);
export const TextAlignLeft20Regular = /* @__PURE__ */ themedIcon(
  FluentTextAlignLeft20Regular,
  'TextAlignLeft20Regular',
);
export const TextAlignRight20Regular = /* @__PURE__ */ themedIcon(
  FluentTextAlignRight20Regular,
  'TextAlignRight20Regular',
);
export const TextBold20Regular = /* @__PURE__ */ themedIcon(
  FluentTextBold20Regular,
  'TextBold20Regular',
);
export const TextBulletListDismiss20Regular = /* @__PURE__ */ themedIcon(
  FluentTextBulletListDismiss20Regular,
  'TextBulletListDismiss20Regular',
);
export const TextBulletListLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentTextBulletListLtr20Regular,
  'TextBulletListLtr20Regular',
);
export const TextDensity20Regular = /* @__PURE__ */ themedIcon(
  FluentTextDensity20Regular,
  'TextDensity20Regular',
);
export const TextFont20Regular = /* @__PURE__ */ themedIcon(
  FluentTextFont20Regular,
  'TextFont20Regular',
);
export const TextItalic20Regular = /* @__PURE__ */ themedIcon(
  FluentTextItalic20Regular,
  'TextItalic20Regular',
);
export const TextNumberListLtr20Regular = /* @__PURE__ */ themedIcon(
  FluentTextNumberListLtr20Regular,
  'TextNumberListLtr20Regular',
);
export const TextQuote20Regular = /* @__PURE__ */ themedIcon(
  FluentTextQuote20Regular,
  'TextQuote20Regular',
);
export const TextStrikethrough20Regular = /* @__PURE__ */ themedIcon(
  FluentTextStrikethrough20Regular,
  'TextStrikethrough20Regular',
);
export const TextUnderline20Regular = /* @__PURE__ */ themedIcon(
  FluentTextUnderline20Regular,
  'TextUnderline20Regular',
);
export const ThumbDislike20Filled = /* @__PURE__ */ themedIcon(
  FluentThumbDislike20Filled,
  'ThumbDislike20Filled',
);
export const ThumbDislike20Regular = /* @__PURE__ */ themedIcon(
  FluentThumbDislike20Regular,
  'ThumbDislike20Regular',
);
export const ThumbLike20Filled = /* @__PURE__ */ themedIcon(
  FluentThumbLike20Filled,
  'ThumbLike20Filled',
);
export const ThumbLike20Regular = /* @__PURE__ */ themedIcon(
  FluentThumbLike20Regular,
  'ThumbLike20Regular',
);
export const Video20Regular = /* @__PURE__ */ themedIcon(FluentVideo20Regular, 'Video20Regular');
export const Warning16Regular = /* @__PURE__ */ themedIcon(
  FluentWarning16Regular,
  'Warning16Regular',
);
export const WeatherMoon20Filled = /* @__PURE__ */ themedIcon(
  FluentWeatherMoon20Filled,
  'WeatherMoon20Filled',
);
export const WeatherSunny20Filled = /* @__PURE__ */ themedIcon(
  FluentWeatherSunny20Filled,
  'WeatherSunny20Filled',
);
export const Wrench20Regular = /* @__PURE__ */ themedIcon(FluentWrench20Regular, 'Wrench20Regular');
