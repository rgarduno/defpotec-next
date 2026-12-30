"use client";

import { useRef } from "react";
import { Provider } from "react-redux";
import { MotionConfig } from "framer-motion";
import { Toaster } from "react-hot-toast";
import { store } from "./store";

export default function StoreProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const storeRef = useRef(store);

  return (
    <Provider store={storeRef.current}>
      <MotionConfig reducedMotion="user">
        <Toaster
          position="top-center"
          toastOptions={{
            duration: 4000,
            style: { background: "#1a1a1a", color: "#fff", border: "1px solid #333" },
            success: { iconTheme: { primary: "#006828", secondary: "#fff" } },
            error: { iconTheme: { primary: "#9B0000", secondary: "#fff" } },
          }}
        />
        {children}
      </MotionConfig>
    </Provider>
  );
}
