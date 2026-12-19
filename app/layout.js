export const metadata = {
  title: "Real-Time ECG Arrhythmia & Biomedical AI Monitor",
  description: "3D Signal Processing & 1D-CNN ECG Arrhythmia Classifier",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, backgroundColor: "#020617" }}>{children}</body>
    </html>
  );
}
