"use client";
// NeoModal, dialog popup. Di HP tampil sebagai lembar dari bawah (BottomSheet)
// yang bisa ditarik untuk ditutup; di desktop dialog di tengah layar.

import BottomSheet from "@/components/mobile/BottomSheet";

/**
 * Props:
 *   isOpen, onClose, title, children
 *   footer  : elemen opsional di baris bawah (biasanya tombol aksi)
 *   size    : sm|md|lg|xl → lebar maksimal kotak (default: md)
 */
export default function NeoModal({ footer, children, ...props }) {
  return (
    <BottomSheet {...props} footer={footer && <div className="flex justify-end gap-3 max-sm:[&>*]:flex-1 max-sm:[&>*]:min-h-[48px]">{footer}</div>}>
      {children}
    </BottomSheet>
  );
}
