import React, { useState } from 'react';
import { Menu, Plus, Send, X } from 'lucide-react';
import { NavSection } from '../types';
import { toArabicDigits } from '../data/quran';

interface HeaderProps {
  activeSection: NavSection;
  isOwner: boolean;
  pendingCount: number;
  onNavigate: (section: NavSection) => void;
  onOpenAddVideo: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  isOwner,
  pendingCount,
  onNavigate,
  onOpenAddVideo,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: { id: NavSection; label: string }[] = [
    { id: 'home', label: 'الرئيسية' },
    { id: 'videos', label: 'المكتبة المرئية' },
    { id: 'quran', label: 'القرآن الكريم' },
    { id: 'prayer', label: 'مواقيت الصلاة' },
    { id: 'qibla', label: 'اتجاه القبلة' },
    { id: 'azkar', label: 'الأذكار والسبحة' },
    { id: 'saved', label: 'قائمتي' },
    ...(isOwner
      ? [
          {
            id: 'admin' as NavSection,
            label:
              pendingCount > 0
                ? `لوحة الإدارة (${toArabicDigits(pendingCount)})`
                : 'لوحة الإدارة',
          },
        ]
      : []),
  ];

  const handleNavClick = (section: NavSection) => {
    onNavigate(section);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#F9F8F4]/95 dark:bg-[#0D1210]/95 backdrop-blur-md border-b border-stone-200/80 dark:border-stone-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:gap-6">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('home')}
          className="font-editorial text-2xl font-bold tracking-tight text-[#0F4C3A] dark:text-[#7CC4A6] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C3A] rounded-md px-1"
        >
          رسالة الإسلام
        </button>

        {/* Zone 2: Navigation Links */}
        <nav
          aria-label="التنقل الرئيسي"
          className="hidden lg:flex items-center gap-4 xl:gap-6 text-[13px] xl:text-sm font-medium"
        >
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative py-2 whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C3A] rounded-sm ${
                  isActive
                    ? 'text-[#0F4C3A] dark:text-[#86D1B1] font-semibold'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-[#0F4C3A] dark:bg-[#86D1B1]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAddVideo}
            className="hidden sm:inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C3A] hover:bg-[#0B3B2D] dark:bg-[#16654E] dark:hover:bg-[#1C7B5F] rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0F4C3A]"
          >
            {isOwner ? (
              <>
                <Plus className="w-4 h-4" />
                <span>نشر فيديو</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>اقترح فيديو</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'إغلاق القائمة' : 'فتح القائمة'}
            aria-expanded={mobileMenuOpen}
            className="lg:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-stone-200 dark:border-stone-800 bg-[#F9F8F4] dark:bg-[#0D1210] px-4 py-4 space-y-2">
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`w-full text-right px-4 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#0F4C3A]/10 text-[#0F4C3A] dark:bg-[#86D1B1]/15 dark:text-[#86D1B1] font-semibold'
                    : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800/60'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onOpenAddVideo();
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F4C3A] rounded-lg hover:bg-[#0B3B2D] transition-colors cursor-pointer"
          >
            {isOwner ? (
              <>
                <Plus className="w-4 h-4" />
                <span>نشر فيديو</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>اقترح فيديو</span>
              </>
            )}
          </button>
        </div>
      )}
    </header>
  );
};
