// Một bộ biểu tượng duy nhất (Lucide, nét 1.75px) cho toàn app: không dùng emoji hay ký tự thay biểu tượng.
// Biểu tượng đi kèm chữ nên được ẩn với trình đọc màn hình (aria-hidden).
import {
  AlertTriangle,
  ArrowLeft,
  UserRound,
  BarChart3,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  FileText,
  Eye,
  Hourglass,
  House,
  Inbox,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Library,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Phone,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserX,
  Users,
  X,
  XCircle,
  Archive,
  ArchiveRestore,
} from 'lucide-react';

const wrap = (Icon) =>
  function AppIcon({ size = 18, className = '', ...rest }) {
    return <Icon size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" className={`icon ${className}`} {...rest} />;
  };

export const IconAlert = wrap(AlertTriangle);
export const IconArrowBack = wrap(ArrowLeft);
export const IconSideClose = wrap(PanelLeftClose);
export const IconSideOpen = wrap(PanelLeftOpen);
export const IconChart = wrap(BarChart3);
export const IconBell = wrap(Bell);
export const IconGuide = wrap(BookOpen);
export const IconContact = wrap(Phone);
export const IconCheck = wrap(Check);
export const IconDone = wrap(CheckCircle2);
export const IconBack = wrap(ChevronLeft);
export const IconNext = wrap(ChevronRight);
export const IconTasks = wrap(ClipboardList);
export const IconClock = wrap(Clock);
export const IconDownload = wrap(Download);
export const IconDocument = wrap(FileText);
export const IconInbox = wrap(Inbox);
export const IconKey = wrap(KeyRound);
export const IconHome = wrap(LayoutDashboard);
export const IconHouse = wrap(House);
export const IconCatalog = wrap(Library);
export const IconLogout = wrap(LogOut);
export const IconMenu = wrap(Menu);
export const IconMessage = wrap(MessageSquare);
export const IconAttach = wrap(Paperclip);
export const IconPlus = wrap(Plus);
export const IconWatch = wrap(Eye);
export const IconWaiting = wrap(Hourglass);
export const IconAll = wrap(ListChecks);
export const IconDeclined = wrap(UserX);
export const IconStats = wrap(TrendingUp);
export const IconEdit = wrap(Pencil);
export const IconSend = wrap(Send);
export const IconShield = wrap(ShieldCheck);
export const IconAccept = wrap(UserCheck);
export const IconUsers = wrap(Users);
export const IconUser = wrap(UserRound);
export const IconClose = wrap(X);
export const IconReject = wrap(XCircle);
export const IconArchive = wrap(Archive);
export const IconRestore = wrap(ArchiveRestore);
