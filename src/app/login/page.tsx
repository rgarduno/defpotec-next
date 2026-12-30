"use client";

import { useState, useEffect } from "react";
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut
} from "firebase/auth";
import { auth, db } from "@/firebase/config";
import { doc, setDoc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { useRouter } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";

const ADMIN_EMAILS = ["lx.garduno@gmail.com", "alosgar@gmail.com"];

type ViewState = "login" | "signup" | "reset";

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  
  // Auth state
  const [view, setView] = useState<ViewState>("login");
  const [name, setName] = useState("");
  const [lastname, setLastname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const router = useRouter();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        await routeUser(user);
      } else {
        setCheckingAuth(false);
      }
    });

    return () => unsubscribe();
  }, [router]);

  // Handle successful login routing with Firestore active & role check
  const routeUser = async (user: any) => {
    if (!user) return;
    const userEmail = (user.email || "").toLowerCase();
    const isMasterAdmin = ADMIN_EMAILS.includes(userEmail);

    try {
      let userDocSnap = await getDoc(doc(db, "users", user.uid));
      let userData: any = userDocSnap.exists() ? userDocSnap.data() : null;

      if (!userData && userEmail) {
        const q = query(collection(db, "users"), where("email", "==", userEmail));
        const querySnap = await getDocs(q);
        if (!querySnap.empty) {
          userData = querySnap.docs[0].data();
        }
      }

      // If user is deactivated or was deleted from Firestore (and is not master admin)
      if (userData && userData.active === false) {
        await signOut(auth);
        toast.error("Tu cuenta ha sido desactivada por el administrador.");
        setCheckingAuth(false);
        return;
      }

      const role = userData?.userRole?.toLowerCase();
      if (isMasterAdmin || role === "admin" || role === "operator") {
        toast.success("¡Bienvenido al Panel Administrativo!");
        router.push("/admin");
      } else {
        toast.success("¡Bienvenido a DEFPOTEC!");
        router.push("/paciente");
      }
    } catch (err) {
      console.error("Error routing user:", err);
      router.push("/paciente");
    }
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    const provider = new GoogleAuthProvider();
    try {
      const result = await signInWithPopup(auth, provider);
      await routeUser(result.user);
    } catch (error: any) {
      console.error("Auth error:", error);
      if (error.code !== "auth/popup-closed-by-user") {
        toast.error("Error al iniciar sesión con Google.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return toast.error("Ingresa correo y contraseña.");
    
    setLoading(true);
    try {
      const result = await signInWithEmailAndPassword(auth, email, password);
      await routeUser(result.user);
    } catch (error: any) {
      console.error("Login error:", error);
      if (error.code === "auth/invalid-credential" || error.code === "auth/user-not-found" || error.code === "auth/wrong-password") {
        toast.error("Credenciales incorrectas.");
      } else {
        toast.error("Error al iniciar sesión.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !lastname || !email || !password) return toast.error("Ingresa nombre, apellidos, correo y contraseña.");
    if (password.length < 6) return toast.error("La contraseña debe tener al menos 6 caracteres.");

    setLoading(true);
    try {
      const result = await createUserWithEmailAndPassword(auth, email, password);
      
      // Update Auth Profile with Full Name
      await updateProfile(result.user, {
        displayName: `${name} ${lastname}`.trim()
      });

      // Save user to Firestore with separate name and lastname fields
      await setDoc(doc(db, "users", result.user.uid), {
        name,
        lastname,
        email,
        userRole: "normal"
      });

      await routeUser(result.user);
    } catch (error: any) {
      console.error("Signup error:", error);
      if (error.code === "auth/email-already-in-use") {
        toast.error("Este correo ya está registrado.");
      } else {
        toast.error("Error al crear cuenta.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return toast.error("Ingresa tu correo electrónico.");

    setLoading(true);
    try {
      auth.languageCode = "es"; // Establecer idioma a español para el correo
      await sendPasswordResetEmail(auth, email);
      toast.success("Correo de recuperación enviado. Revisa tu bandeja de entrada.");
      setView("login");
    } catch (error: any) {
      console.error("Reset error:", error);
      toast.error("Error al enviar el correo. Verifica tu dirección.");
    } finally {
      setLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center">
        <div
          role="status"
          aria-label="Cargando"
          className="w-12 h-12 border-4 border-[#006828] border-t-transparent rounded-full animate-spin"
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex flex-col justify-center items-center px-6 py-10 relative overflow-hidden font-sans">
      {/* Glows */}
      <div
        aria-hidden="true"
        className="hidden sm:block absolute top-[-10%] left-[-10%] w-[50%] h-[50%] bg-[#006828]/10 rounded-full blur-[120px] pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="hidden sm:block absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-[#9B0000]/10 rounded-full blur-[120px] pointer-events-none"
      />

      {/* Cartulina Snellen de fondo sutil */}
      <div
        aria-hidden="true"
        className="absolute inset-0 flex flex-col items-center justify-center opacity-[0.02] select-none pointer-events-none scale-75"
      >
        <span className="text-[200px] font-black font-serif">E</span>
        <span className="text-[120px] font-black font-serif tracking-[0.2em]">F P</span>
        <span className="text-[80px] font-black font-serif tracking-[0.3em]">T O Z</span>
      </div>

      <div className="w-full max-w-md bg-[#161616]/80 backdrop-blur-md border border-white/10 rounded-3xl p-8 md:p-10 shadow-2xl relative z-10">
        {/* Brand bar */}
        <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-[#006828] via-[#eab308] to-[#9B0000] rounded-t-3xl" />

        <div className="text-center mb-8">
          <Link
            href="/"
            className="flex flex-col items-center select-none w-max mx-auto mb-6 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            <div className="h-1 w-24 bg-[#006828]" />
            <span className="text-xl font-black tracking-widest my-0.5 text-white">DEFPOTEC MX</span>
            <div className="h-1 w-24 bg-[#9B0000]" />
          </Link>
          <h1 className="text-2xl font-bold text-white mb-2">
            {view === "login" && "Iniciar Sesión"}
            {view === "signup" && "Crear Cuenta"}
            {view === "reset" && "Recuperar Contraseña"}
          </h1>
          <p className="text-slate-400 text-sm">
            {view === "login" && "Ingresa para acceder a las herramientas administrativas o tus citas."}
            {view === "signup" && "Regístrate con tu correo para acceder al sistema."}
            {view === "reset" && "Ingresa tu correo y te enviaremos un enlace para restablecerla."}
          </p>
        </div>

        {/* Form */}
        <form 
          className="flex flex-col gap-4 mb-6" 
          onSubmit={view === "login" ? handleEmailLogin : view === "signup" ? handleEmailSignUp : handlePasswordReset}
        >
          {view === "signup" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-name" className="text-xs text-slate-400 ml-1">
                  Nombre(s) <span className="text-red-400" aria-hidden="true">*</span>
                </label>
                <input
                  id="login-name"
                  type="text"
                  autoComplete="given-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Juan"
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="login-lastname" className="text-xs text-slate-400 ml-1">
                  Apellidos <span className="text-red-400" aria-hidden="true">*</span>
                </label>
                <input
                  id="login-lastname"
                  type="text"
                  autoComplete="family-name"
                  value={lastname}
                  onChange={(e) => setLastname(e.target.value)}
                  placeholder="Pérez"
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                  required
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-email" className="text-xs text-slate-400 ml-1">
              Correo Electrónico
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tu@correo.com"
              className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
              required
            />
          </div>

          {view !== "reset" && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="login-password" className="text-xs text-slate-400 ml-1">
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={view === "signup" ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-4 py-3 pr-12 text-base sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#006828] focus-visible:ring-2 focus-visible:ring-[#4ade80] transition-colors"
                  required
                  minLength={6}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
                >
                  {showPassword ? (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          )}

          {view === "login" && (
            <div className="text-right">
              <button 
                type="button" 
                onClick={() => setView("reset")}
                className="min-h-[44px] inline-flex items-center px-2 text-xs font-medium text-[#4ade80] hover:text-[#86efac] transition-colors cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                ¿Olvidaste tu contraseña?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] mt-2 bg-[#006828] hover:bg-[#00501f] disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3.5 px-6 rounded-xl transition-all shadow-lg hover:shadow-[0_0_15px_rgba(0,104,40,0.3)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
          >
            {loading ? (
              <span
                role="status"
                aria-label="Cargando"
                className="inline-block w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"
              />
            ) : (
              view === "login" ? "Entrar" : view === "signup" ? "Registrarse" : "Enviar Enlace"
            )}
          </button>
        </form>

        <div className="flex items-center gap-4 mb-6">
          <div className="h-px bg-white/10 flex-1" />
          <span className="text-xs text-slate-400 font-medium">O CONTINUAR CON</span>
          <div className="h-px bg-white/10 flex-1" />
        </div>

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full min-h-[44px] flex items-center justify-center gap-3 bg-white hover:bg-neutral-100 disabled:opacity-50 disabled:cursor-not-allowed text-black font-bold py-3.5 px-6 rounded-xl transition-all shadow-md cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#EA4335" d="M12.24 10.285V14.4h6.887c-.648 2.41-2.519 4.114-5.136 4.114-3.478 0-6.3-2.822-6.3-6.3 0-3.478 2.822-6.3 6.3-6.3 1.63 0 3.107.625 4.225 1.72l3.14-3.14A11.9 11.9 0 0 0 12.24 0C5.48 0 0 5.48 0 12.24s5.48 12.24 12.24 12.24c6.82 0 12.24-5.42 12.24-12.24 0-.795-.085-1.56-.225-2.285H12.24z"/>
          </svg>
          Google
        </button>

        <div className="mt-8 text-center text-sm text-slate-400 flex flex-col gap-2">
          {view === "login" ? (
            <p>
              ¿No tienes cuenta?{" "}
              <button
                type="button"
                onClick={() => setView("signup")}
                className="min-h-[44px] inline-flex items-center px-2 text-white font-bold hover:underline cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Regístrate aquí
              </button>
            </p>
          ) : (
            <p>
              ¿Ya tienes cuenta?{" "}
              <button
                type="button"
                onClick={() => setView("login")}
                className="min-h-[44px] inline-flex items-center px-2 text-white font-bold hover:underline cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4ade80]"
              >
                Inicia sesión
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
