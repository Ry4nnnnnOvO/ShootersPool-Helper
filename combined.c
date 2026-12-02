/*
 * ShootersPool combined overlay loader
 *
 * Embeds both original DLLs and loads them into the game process in a
 * controlled order so that:
 *   - shooters_cheat  -> provides the ImGui panel (UI layer)
 *   - snooker v20     -> provides the 3D trajectory/aim line renderer
 *
 * Both payloads hook SwapBuffers. Hook chains execute newest-first, so the
 * load order decides which layer draws first:
 *   load cheat then snooker -> snooker draws first (game matrices intact)
 *   load snooker then cheat -> cheat draws first (its UI matrix is current)
 *
 * SP_LOAD_ORDER selects the order; SP_ORDER_UI_FIRST (default) loads the UI
 * module first which gives snooker the pristine GL state.
 */
#include <windows.h>
#include <stdarg.h>
#include "sp_payloads.h"

#ifndef SP_LOAD_ORDER
#define SP_LOAD_ORDER 0 /* 0 = ui first, 1 = aim first */
#endif

#define SP_MAX_PATH 1024

static char g_logPath[SP_MAX_PATH];
static HMODULE g_hUI = NULL;
static HMODULE g_hAim = NULL;
static volatile LONG g_state = 0; /* 0=init 1=ui ok 2=aim ok 3=both 4=fail */
static char g_uiPath[SP_MAX_PATH];
static char g_aimPath[SP_MAX_PATH];
static DWORD g_startTick = 0;

static void sp_log(const char *fmt, ...)
{
    char buf[2048];
    int n;
    va_list ap;
    HANDLE h;
    DWORD wrote = 0;

    va_start(ap, fmt);
    n = wvsprintfA(buf, fmt, ap);
    va_end(ap);
    if (n <= 0) return;

    OutputDebugStringA("[spcomb] ");
    OutputDebugStringA(buf);
    OutputDebugStringA("\r\n");

    if (!g_logPath[0]) return;
    h = CreateFileA(g_logPath, FILE_APPEND_DATA,
                    FILE_SHARE_READ | FILE_SHARE_WRITE, NULL,
                    OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return;
    SetFilePointer(h, 0, NULL, FILE_END);
    WriteFile(h, buf, (DWORD)n, &wrote, NULL);
    WriteFile(h, "\r\n", 2, &wrote, NULL);
    CloseHandle(h);
}

static BOOL sp_write_file(const char *path, const unsigned char *data, unsigned int len)
{
    HANDLE h;
    DWORD wrote = 0;
    BOOL ok;

    h = CreateFileA(path, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                    FILE_ATTRIBUTE_NORMAL, NULL);
    if (h == INVALID_HANDLE_VALUE) return FALSE;
    ok = WriteFile(h, data, len, &wrote, NULL);
    CloseHandle(h);
    return ok && wrote == len;
}

static void sp_join(char *dst, const char *a, const char *b)
{
    lstrcpynA(dst, a, SP_MAX_PATH);
    lstrcatA(dst, b);
}

static BOOL sp_process_matches(void)
{
    /* Accept the standalone/online clients; the single player build has no
       server-side aim line gate and is not the target. */
    char exe[SP_MAX_PATH];
    char *base;
    DWORD n;

    n = GetModuleFileNameA(NULL, exe, SP_MAX_PATH);
    if (!n || n >= SP_MAX_PATH) return TRUE;
    base = exe;
    {
        char *p = exe;
        while (*p) {
            if (*p == '\\' || *p == '/') base = p + 1;
            p++;
        }
    }
    if (lstrcmpiA(base, "ShootersPool.exe") == 0) return TRUE;
    if (lstrcmpiA(base, "ShootersPool Online.exe") == 0) return TRUE;
    if (lstrcmpiA(base, "ShootersPool Online Standalone.exe") == 0) return TRUE;
    return TRUE;
}

static DWORD WINAPI sp_worker(LPVOID param)
{
    char tmp[SP_MAX_PATH];
    char dir[SP_MAX_PATH];
    char pidbuf[32];
    DWORD t0;
    int stage = 0;

    (void)param;
    g_startTick = GetTickCount();
    t0 = g_startTick;

    sp_log("worker start pid=%lu", (unsigned long)GetCurrentProcessId());
    if (!sp_process_matches()) {
        sp_log("host process not recognised, aborting");
        g_state = 4;
        return 1;
    }

    if (!GetTempPathA(SP_MAX_PATH, tmp)) {
        sp_log("GetTempPath failed err=%lu", (unsigned long)GetLastError());
        g_state = 4;
        return 1;
    }
    wsprintfA(pidbuf, "spcomb_%lu", (unsigned long)GetCurrentProcessId());
    sp_join(dir, tmp, pidbuf);
    CreateDirectoryA(dir, NULL);
    sp_log("workdir %s", dir);

    sp_join(g_uiPath, dir, "\\sp_ui.dll");
    sp_join(g_aimPath, dir, "\\sp_aim.dll");

    if (!sp_write_file(g_uiPath, g_dll_cheat_data, g_dll_cheat_len)) {
        sp_log("write ui payload failed err=%lu", (unsigned long)GetLastError());
        g_state = 4;
        return 1;
    }
    sp_log("ui payload written %u bytes -> %s", g_dll_cheat_len, g_uiPath);

    if (!sp_write_file(g_aimPath, g_dll_snooker_data, g_dll_snooker_len)) {
        sp_log("write aim payload failed err=%lu", (unsigned long)GetLastError());
        g_state = 4;
        return 1;
    }
    sp_log("aim payload written %u bytes -> %s", g_dll_snooker_len, g_aimPath);

    /* Give the game time to create its GL context and enter the match state
       before any hook installation happens. */
    Sleep(2000);
    sp_log("waited %lu ms, installing modules", (unsigned long)(GetTickCount() - t0));

#if SP_LOAD_ORDER == 0
    /* UI first: snooker then sits on top of the hook chain and therefore runs
       before the ImGui pass, so the 3D path lines use the game's matrices. */
    g_hUI = LoadLibraryA(g_uiPath);
    sp_log("LoadLibrary(ui) = %p err=%lu", (void *)g_hUI, (unsigned long)GetLastError());
    if (g_hUI) { stage |= 1; g_state = 1; }
    Sleep(1200);

    g_hAim = LoadLibraryA(g_aimPath);
    sp_log("LoadLibrary(aim) = %p err=%lu", (void *)g_hAim, (unsigned long)GetLastError());
    if (g_hAim) { stage |= 2; g_state = 3; }
#else
    /* Aim first: only use when the snooker build rejects an existing hook and
       the ImGui layer is willing to hook an already-detoured entry. */
    g_hAim = LoadLibraryA(g_aimPath);
    sp_log("LoadLibrary(aim) = %p err=%lu", (void *)g_hAim, (unsigned long)GetLastError());
    if (g_hAim) { stage |= 2; g_state = 2; }
    Sleep(1200);

    g_hUI = LoadLibraryA(g_uiPath);
    sp_log("LoadLibrary(ui) = %p err=%lu", (void *)g_hUI, (unsigned long)GetLastError());
    if (g_hUI) { stage |= 1; g_state = 3; }
#endif

    if (stage == 0) {
        g_state = 4;
        sp_log("FAILED: no module loaded");
    } else if (stage != 3) {
        sp_log("PARTIAL: only %s loaded", (stage == 1) ? "ui" : "aim");
    } else {
        sp_log("READY: ui+aim active after %lu ms", (unsigned long)(GetTickCount() - t0));
    }

    return 0;
}

static void sp_init(HMODULE self)
{
    char tmp[SP_MAX_PATH];

    (void)self;
    g_logPath[0] = 0;
    if (GetTempPathA(SP_MAX_PATH, tmp)) {
        sp_join(g_logPath, tmp, "spcombined.log");
    }

    sp_log("======== combined loader attached (order=%d build=%s %s) ========",
           SP_LOAD_ORDER, __DATE__, __TIME__);

    CreateThread(NULL, 0, sp_worker, NULL, 0, NULL);
}

/* ---- small public surface so the injector can query readiness ---- */
__declspec(dllexport) int sp_combined_state(void) { return (int)g_state; }
__declspec(dllexport) unsigned long sp_combined_uptime(void)
{
    return g_startTick ? (unsigned long)(GetTickCount() - g_startTick) : 0;
}
__declspec(dllexport) unsigned long sp_combined_unload(void)
{
    if (g_hAim && FreeLibrary(g_hAim)) { sp_log("aim module freed"); g_hAim = NULL; }
    if (g_hUI && FreeLibrary(g_hUI)) { sp_log("ui module freed"); g_hUI = NULL; }
    return (unsigned long)((g_hAim || g_hUI) ? 0 : 1);
}

BOOL WINAPI DllMain(HINSTANCE hinst, DWORD reason, LPVOID reserved)
{
    (void)reserved;
    if (reason == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(hinst);
        sp_init(hinst);
    }
    return TRUE;
}
