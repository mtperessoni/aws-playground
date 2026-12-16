/**
 * The design system. Import from `@/ui`, never from a file inside it:
 *   import { Button, Field, Input, NodeCard, cn } from '@/ui'
 * Tokens live in `./tokens.css`; the living gallery is at `#/design-system`.
 */
export { cn } from './cn'
export {
  COMPONENT_ICON_IDS,
  ComponentIcon,
  type ComponentIconProps,
  hasComponentIcon,
} from './domain/ComponentIcon'
export {
  BOUNDARY_KINDS,
  type BoundaryKind,
  type BoundaryState,
  ContainerBoundary,
  type ContainerBoundaryProps,
} from './domain/ContainerBoundary'
// Domain visuals
export {
  CATEGORY_STYLES,
  type CategoryId,
  COMPONENT_CATEGORY,
  categoryOf,
} from './domain/categories'
export { EdgeSample } from './domain/EdgeSample'
export { ExplanationBlock, type ExplanationBlockProps } from './domain/ExplanationBlock'
export { EDGE_KINDS, type EdgeKind, edgeStyle } from './domain/edgeStyles'
export { type DiagramScope, MiniDiagram, type MiniDiagramProps } from './domain/MiniDiagram'
export {
  NodeCard,
  type NodeCardProps,
  type NodeValidation,
} from './domain/NodeCard'
export {
  MetricBar,
  type MetricBarProps,
  StatTile,
  type StatTileProps,
  StatusMark,
} from './domain/StatTile'
export { ViolationItem, type ViolationItemProps } from './domain/ViolationItem'
export { useControllableState } from './hooks'
// Primitives
export {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './primitives/Accordion'
export {
  Badge,
  type BadgeProps,
  badgeVariants,
  SeverityBadge,
  type SeverityBadgeProps,
  type SeverityLevel,
} from './primitives/Badge'
export { Button, type ButtonProps, buttonVariants } from './primitives/Button'
export { Callout, type CalloutProps } from './primitives/Callout'
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from './primitives/Card'
export { Checkbox, type CheckboxProps } from './primitives/Checkbox'
export {
  Combobox,
  type ComboboxOption,
  type ComboboxProps,
} from './primitives/Combobox'
export {
  type CommandItemDef,
  CommandPalette,
  type CommandPaletteProps,
} from './primitives/CommandPalette'
export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from './primitives/ContextMenu'
export {
  ConfirmDialog,
  type ConfirmDialogProps,
  Dialog,
  DialogClose,
  DialogContent,
  type DialogContentProps,
  DialogTrigger,
} from './primitives/Dialog'
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from './primitives/DropdownMenu'
export { EmptyState, type EmptyStateProps } from './primitives/EmptyState'
export { Field, type FieldProps, Label, useFieldProps } from './primitives/Field'
export { IconButton, type IconButtonProps } from './primitives/IconButton'
export {
  Input,
  type InputProps,
  SearchInput,
  type SearchInputProps,
  Textarea,
  type TextareaProps,
} from './primitives/Input'
export { Kbd } from './primitives/Kbd'
export { NumberInput, type NumberInputProps } from './primitives/NumberInput'
export {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from './primitives/Popover'
export {
  Meter,
  type MeterProps,
  type MeterThresholds,
  meterStatus,
  Progress,
  type ProgressProps,
  type Status,
} from './primitives/Progress'
export { RadioGroup, RadioItem } from './primitives/RadioGroup'
export {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  useGroupRef,
  usePanelRef,
} from './primitives/Resizable'
export { ScrollArea, type ScrollAreaProps } from './primitives/ScrollArea'
export {
  SegmentedControl,
  type SegmentedControlProps,
  type SegmentedOption,
} from './primitives/SegmentedControl'
export { Select, type SelectOption, type SelectProps } from './primitives/Select'
export { Separator } from './primitives/Separator'
export {
  Sheet,
  SheetClose,
  SheetContent,
  type SheetContentProps,
  SheetTrigger,
} from './primitives/Sheet'
export { Skeleton } from './primitives/Skeleton'
export { Slider, type SliderProps } from './primitives/Slider'
export { Spinner } from './primitives/Spinner'
export { Switch, type SwitchProps } from './primitives/Switch'
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './primitives/Table'
export { Tabs, TabsContent, TabsList, TabsTrigger } from './primitives/Tabs'
export { Toaster, toast } from './primitives/Toast'
export { Tooltip, type TooltipProps, TooltipProvider } from './primitives/Tooltip'
export { ThemeToggle } from './theme/ThemeToggle'
// Theme
export {
  applyTheme,
  initTheme,
  type ResolvedTheme,
  resolveTheme,
  THEME_STORAGE_KEY,
  type ThemePreference,
  useThemeStore,
} from './theme/themeStore'
