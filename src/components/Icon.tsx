import { createElement } from 'react'
import {
  AppWindow, BadgeDollarSign, Banknote, Bell, Box, Boxes, Briefcase, Building, Building2, Calculator,
  Calendar, Car, Clock, ClipboardList, Cloud, Contact, Cpu, CreditCard, Database, Factory, FileSignature,
  FileText, Flag, FolderOpen, Gift, Globe, GraduationCap, HandCoins, Handshake, Hash, Headset, Heart, Home,
  IdCard, Inbox, Key, Landmark, Layers, LifeBuoy, Lock, Mail, MapPin, Megaphone, MessageSquare, Monitor,
  Network, NotebookText, Package, PackageCheck, Plane, Receipt, Repeat, Scroll, Send, Server, Shield,
  ShieldCheck, ShoppingCart, Smartphone, Star, Stethoscope, Store, Tag, Target, Ticket, TrendingUp, Truck,
  User, UserCheck, Users, Wallet, Warehouse, Workflow, Zap,
} from 'lucide'

/** An icon's SVG elements, as Lucide (ISC license) ships them: [tag, attributes] pairs on a 24x24 grid. */
type IconNode = [string, Record<string, string | number>][]

export interface IconDef { id: string; label: string; group: string; node: IconNode }

const n = (x: unknown) => x as IconNode

/**
 * The icon library offered in pickers. The first eight ids are the defaults the model uses
 * (person, company, deal, agreement, order for concepts; user, app, hub for participants).
 */
export const ICON_LIBRARY: IconDef[] = [
  { id: 'person', label: 'Person', group: 'People', node: n(User) },
  { id: 'company', label: 'Company', group: 'Organizations', node: n(Building2) },
  { id: 'deal', label: 'Deal', group: 'Sales', node: n(Tag) },
  { id: 'agreement', label: 'Agreement', group: 'Documents', node: n(FileSignature) },
  { id: 'order', label: 'Order', group: 'Commerce', node: n(ShoppingCart) },
  { id: 'user', label: 'User', group: 'People', node: n(User) },
  { id: 'app', label: 'Application', group: 'Systems', node: n(AppWindow) },
  { id: 'hub', label: 'Integration hub', group: 'Systems', node: n(Workflow) },

  { id: 'users', label: 'Group', group: 'People', node: n(Users) },
  { id: 'user-check', label: 'Verified person', group: 'People', node: n(UserCheck) },
  { id: 'contact', label: 'Contact card', group: 'People', node: n(Contact) },
  { id: 'id-card', label: 'ID card', group: 'People', node: n(IdCard) },
  { id: 'briefcase', label: 'Employee', group: 'People', node: n(Briefcase) },
  { id: 'headset', label: 'Agent', group: 'People', node: n(Headset) },
  { id: 'graduation-cap', label: 'Student', group: 'People', node: n(GraduationCap) },
  { id: 'stethoscope', label: 'Patient or clinician', group: 'People', node: n(Stethoscope) },

  { id: 'building', label: 'Office', group: 'Organizations', node: n(Building) },
  { id: 'factory', label: 'Factory', group: 'Organizations', node: n(Factory) },
  { id: 'store', label: 'Store', group: 'Organizations', node: n(Store) },
  { id: 'landmark', label: 'Institution', group: 'Organizations', node: n(Landmark) },
  { id: 'home', label: 'Household', group: 'Organizations', node: n(Home) },
  { id: 'map-pin', label: 'Location', group: 'Organizations', node: n(MapPin) },

  { id: 'handshake', label: 'Handshake', group: 'Sales', node: n(Handshake) },
  { id: 'target', label: 'Target', group: 'Sales', node: n(Target) },
  { id: 'trending-up', label: 'Forecast', group: 'Sales', node: n(TrendingUp) },
  { id: 'badge-dollar', label: 'Price', group: 'Sales', node: n(BadgeDollarSign) },
  { id: 'megaphone', label: 'Campaign', group: 'Sales', node: n(Megaphone) },
  { id: 'star', label: 'Favorite', group: 'Sales', node: n(Star) },
  { id: 'gift', label: 'Offer', group: 'Sales', node: n(Gift) },

  { id: 'file-text', label: 'Document', group: 'Documents', node: n(FileText) },
  { id: 'scroll', label: 'Policy', group: 'Documents', node: n(Scroll) },
  { id: 'clipboard', label: 'Checklist', group: 'Documents', node: n(ClipboardList) },
  { id: 'notebook', label: 'Notes', group: 'Documents', node: n(NotebookText) },
  { id: 'folder', label: 'Case or folder', group: 'Documents', node: n(FolderOpen) },
  { id: 'receipt', label: 'Invoice', group: 'Documents', node: n(Receipt) },

  { id: 'package', label: 'Product', group: 'Commerce', node: n(Package) },
  { id: 'package-check', label: 'Fulfilment', group: 'Commerce', node: n(PackageCheck) },
  { id: 'box', label: 'Item', group: 'Commerce', node: n(Box) },
  { id: 'boxes', label: 'Inventory', group: 'Commerce', node: n(Boxes) },
  { id: 'truck', label: 'Shipment', group: 'Commerce', node: n(Truck) },
  { id: 'warehouse', label: 'Warehouse', group: 'Commerce', node: n(Warehouse) },
  { id: 'car', label: 'Vehicle', group: 'Commerce', node: n(Car) },
  { id: 'plane', label: 'Travel', group: 'Commerce', node: n(Plane) },

  { id: 'credit-card', label: 'Payment', group: 'Finance', node: n(CreditCard) },
  { id: 'wallet', label: 'Account balance', group: 'Finance', node: n(Wallet) },
  { id: 'banknote', label: 'Cash', group: 'Finance', node: n(Banknote) },
  { id: 'hand-coins', label: 'Revenue', group: 'Finance', node: n(HandCoins) },
  { id: 'calculator', label: 'Quote', group: 'Finance', node: n(Calculator) },

  { id: 'life-buoy', label: 'Support case', group: 'Service', node: n(LifeBuoy) },
  { id: 'ticket', label: 'Ticket', group: 'Service', node: n(Ticket) },
  { id: 'message', label: 'Message', group: 'Service', node: n(MessageSquare) },
  { id: 'mail', label: 'Email', group: 'Service', node: n(Mail) },
  { id: 'bell', label: 'Notification', group: 'Service', node: n(Bell) },
  { id: 'inbox', label: 'Queue', group: 'Service', node: n(Inbox) },
  { id: 'send', label: 'Outbound', group: 'Service', node: n(Send) },
  { id: 'calendar', label: 'Event or booking', group: 'Service', node: n(Calendar) },
  { id: 'clock', label: 'Schedule', group: 'Service', node: n(Clock) },
  { id: 'heart', label: 'Health', group: 'Service', node: n(Heart) },
  { id: 'flag', label: 'Milestone', group: 'Service', node: n(Flag) },

  { id: 'database', label: 'Database', group: 'Systems', node: n(Database) },
  { id: 'server', label: 'Server', group: 'Systems', node: n(Server) },
  { id: 'cloud', label: 'Cloud app', group: 'Systems', node: n(Cloud) },
  { id: 'network', label: 'Network', group: 'Systems', node: n(Network) },
  { id: 'globe', label: 'Website', group: 'Systems', node: n(Globe) },
  { id: 'smartphone', label: 'Mobile app', group: 'Systems', node: n(Smartphone) },
  { id: 'monitor', label: 'Desktop app', group: 'Systems', node: n(Monitor) },
  { id: 'cpu', label: 'Device', group: 'Systems', node: n(Cpu) },
  { id: 'layers', label: 'Platform', group: 'Systems', node: n(Layers) },
  { id: 'repeat', label: 'Sync', group: 'Systems', node: n(Repeat) },
  { id: 'zap', label: 'Event', group: 'Systems', node: n(Zap) },
  { id: 'shield', label: 'Security', group: 'Systems', node: n(Shield) },
  { id: 'shield-check', label: 'Compliance', group: 'Systems', node: n(ShieldCheck) },
  { id: 'key', label: 'Credential', group: 'Systems', node: n(Key) },
  { id: 'lock', label: 'Private data', group: 'Systems', node: n(Lock) },
  { id: 'hash', label: 'Identifier', group: 'Systems', node: n(Hash) },
]

const byId = new Map(ICON_LIBRARY.map((d) => [d.id, d]))
export const iconDef = (id: string | undefined): IconDef => byId.get(id ?? '') ?? byId.get('box')!

function Shapes({ name }: { name: string }) {
  return <>{iconDef(name).node.map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}</>
}

export function Icon({ name, size = 18, strokeWidth = 2 }: { name: string; size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <Shapes name={name} />
    </svg>
  )
}

/** The same icon for use inside an SVG scene, centered on (x, y). */
export function SvgIcon({ name, x, y, size = 18, color = 'currentColor', strokeWidth = 2 }: {
  name: string; x: number; y: number; size?: number; color?: string; strokeWidth?: number
}) {
  const s = size / 24
  return (
    <g transform={`translate(${x - size / 2} ${y - size / 2}) scale(${s})`} fill="none" stroke={color}
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <Shapes name={name} />
    </g>
  )
}
