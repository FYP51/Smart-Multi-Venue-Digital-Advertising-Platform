import { redirect } from "next/navigation";

// The portal has no public home page: /dashboard sends visitors without a session to /login.
export default function Home() {
  redirect("/dashboard");
}
