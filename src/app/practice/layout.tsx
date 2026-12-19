import "./practice.css";

export const metadata = {
  title: "Practice - Bach Tran",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <div className="site-container practice">{children}</div>;
}
