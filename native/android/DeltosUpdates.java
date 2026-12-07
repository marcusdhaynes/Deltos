package com.marcusdhaynes.updates;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Application;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/** The publisher-signed GitHub channel only. No UI, permission changes or input simulation. */
public final class DeltosUpdates extends ContentProvider {
    private static final String APP = DeltosUpdateConfig.FIXTURE ? "com.marcusdhaynes.deltos.updaterqa" : "com.marcusdhaynes.deltos";
    private static final String TAG = "DeltosUpdates";
    private static final String BASE = DeltosUpdateConfig.FIXTURE
        ? "http://10.0.2.2:8765/" : "https://github.com/marcusdhaynes/Deltos/releases/download/";
    private static final String FEED = DeltosUpdateConfig.FIXTURE
        ? BASE + "deltos-android-feed/deltos-update.json"
        : "https://raw.githubusercontent.com/marcusdhaynes/Deltos/android-update-feed/deltos-update.json";
    private static final long MAX_APK = 160L * 1024 * 1024;
    private static final long QUIET = 120_000L;
    private static final int JOB = 21337;
    private static final Object STATE = new Object();
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static int started;
    private static long activityAt = -QUIET;
    private static boolean reserved;

    @Override public boolean onCreate() {
        Context c = getContext();
        if (c == null || Build.VERSION.SDK_INT < 31 || !APP.equals(c.getPackageName())
                || !DeltosUpdateConfig.CERT.matches("[0-9a-f]{64}")) return true;
        ((Application) c.getApplicationContext()).registerActivityLifecycleCallbacks(new Application.ActivityLifecycleCallbacks() {
            public void onActivityCreated(Activity a, Bundle b) { touch(); }
            public void onActivityStarted(Activity a) { synchronized (STATE) { started++; touch(); } }
            public void onActivityResumed(Activity a) { touch(); }
            public void onActivityPaused(Activity a) { touch(); }
            public void onActivityStopped(Activity a) { synchronized (STATE) { started = Math.max(0, started - 1); touch(); } }
            public void onActivitySaveInstanceState(Activity a, Bundle b) {}
            public void onActivityDestroyed(Activity a) { touch(); }
        });
        JobScheduler scheduler = c.getSystemService(JobScheduler.class);
        if (scheduler != null && scheduler.getPendingJob(JOB) == null) {
            JobInfo.Builder b = new JobInfo.Builder(JOB, new ComponentName(c, UpdateJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setRequiresBatteryNotLow(true).setPersisted(true);
            if (DeltosUpdateConfig.FIXTURE) b.setMinimumLatency(QUIET + 10_000L);
            else b.setPeriodic(15 * 60_000L);
            try {
                int result = scheduler.schedule(b.build());
                Log.i(TAG, "Updater schedule result " + result);
            } catch (RuntimeException error) {
                Log.w(TAG, "Updater schedule failed: " + error.getClass().getSimpleName());
            }
        }
        return true;
    }

    private static void touch() { synchronized (STATE) { activityAt = SystemClock.elapsedRealtime(); } }
    private static boolean quiet() {
        ActivityManager.RunningAppProcessInfo process = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(process);
        return started == 0 && SystemClock.elapsedRealtime() - activityAt >= QUIET
                && process.importance > ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE;
    }

    public static final class UpdateJob extends JobService {
        private AtomicBoolean cancel;
        @Override public boolean onStartJob(JobParameters p) {
            Log.i(TAG, "Android started update job " + p.getJobId());
            AtomicBoolean token = new AtomicBoolean();
            cancel = token;
            IO.execute(() -> {
                try { if (!token.get()) check(getApplicationContext(), token); }
                catch (Exception e) { Log.w(TAG, "Update check: " + e.getClass().getSimpleName()); }
                finally { if (!token.get()) jobFinished(p, false); }
            });
            return true;
        }
        @Override public boolean onStopJob(JobParameters p) {
            if (cancel != null) cancel.set(true);
            return true;
        }
    }

    public static final class Result extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent intent) {
            if (!(APP + ".UPDATE_RESULT").equals(intent.getAction())) return;
            int session = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
            int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            int version = intent.getIntExtra("version", -1);
            if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && session >= 0) {
                // Android still has the final say. Never launch or automate the prompt.
                c.getSharedPreferences("deltos_update", 0).edit().putInt("approvalRequired", version).apply();
                try { c.getPackageManager().getPackageInstaller().abandonSession(session); }
                catch (RuntimeException ignored) {}
            }
            Log.i(TAG, "Android install result " + status + " for version " + version);
        }
    }

    private static void check(Context c, AtomicBoolean token) throws Exception {
        if (Build.VERSION.SDK_INT < 31 || !APP.equals(c.getPackageName())
                || !DeltosUpdateConfig.CERT.matches("[0-9a-f]{64}")) return;
        synchronized (STATE) { if (reserved || !quiet()) return; }
        PackageManager pm = c.getPackageManager();
        if (!pm.canRequestPackageInstalls()) return;
        PackageInfo current = pm.getPackageInfo(APP, PackageManager.GET_SIGNING_CERTIFICATES);
        if (!DeltosUpdateConfig.CERT.equals(signer(current))) return;
        JSONObject release = new JSONObject(new String(readManifest(), StandardCharsets.UTF_8));
        int version = release.getInt("versionCode");
        long size = release.getLong("size");
        String tag = release.getString("tag");
        String file = release.getString("file");
        String digest = release.getString("sha256").toLowerCase(Locale.ROOT);
        if (!APP.equals(release.getString("packageName"))
                || !DeltosUpdateConfig.CERT.equals(release.getString("signerSha256"))
                || version <= current.getLongVersionCode() || size <= 0 || size > MAX_APK
                || !digest.matches("[0-9a-f]{64}") || !tag.matches("deltos-android-[1-9][0-9]{0,9}")
                || !tag.equals("deltos-android-" + version) || !file.equals("Deltos.apk")
                || version == c.getSharedPreferences("deltos_update", 0).getInt("approvalRequired", -1)
                || token.get()) return;
        File apk = File.createTempFile("deltos-update-", ".apk", c.getCacheDir());
        try {
            HttpURLConnection h = connection(BASE + tag + "/" + file);
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                byte[] buffer = new byte[65_536];
                long total = 0;
                for (int n; (n = in.read(buffer)) != -1;) {
                    if (token.get()) return;
                    total += n;
                    if (total > size) throw new SecurityException("oversize");
                    hash.update(buffer, 0, n);
                    out.write(buffer, 0, n);
                }
                if (total != size || !digest.equals(hex(hash.digest()))) throw new SecurityException("digest");
            } finally { h.disconnect(); }
            PackageInfo next = pm.getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (next == null || !APP.equals(next.packageName) || next.getLongVersionCode() != version
                    || next.applicationInfo == null || next.applicationInfo.targetSdkVersion < 35
                    || !DeltosUpdateConfig.CERT.equals(signer(next))) return;
            install(c, apk, size, version, token);
        } finally { if (!apk.delete()) apk.deleteOnExit(); }
    }

    private static void install(Context c, File apk, long size, int version, AtomicBoolean token) throws Exception {
        PackageInstaller installer = c.getPackageManager().getPackageInstaller();
        if (!installer.getMySessions().isEmpty() || token.get()) return;
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(APP);
        params.setSize(size);
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        if (Build.VERSION.SDK_INT >= 33) params.setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE);
        int id = installer.createSession(params);
        boolean committed = false;
        try (PackageInstaller.Session session = installer.openSession(id)) {
            try (InputStream in = new java.io.FileInputStream(apk);
                 OutputStream out = session.openWrite("base.apk", 0, size)) {
                byte[] bytes = new byte[65_536];
                for (int n; (n = in.read(bytes)) != -1;) {
                    if (token.get()) return;
                    out.write(bytes, 0, n);
                }
                session.fsync(out);
            }
            synchronized (STATE) {
                if (token.get() || reserved || !quiet()) return;
                reserved = true;
                try {
                    Intent result = new Intent(c, Result.class).setAction(APP + ".UPDATE_RESULT").putExtra("version", version);
                    session.commit(PendingIntent.getBroadcast(c, id, result,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE).getIntentSender());
                    committed = true;
                    Log.i(TAG, "Submitted publisher-signed version " + version);
                } finally { reserved = false; }
            }
        } finally {
            if (!committed) {
                try { installer.abandonSession(id); }
                catch (RuntimeException ignored) {}
            }
        }
    }

    private static HttpURLConnection connection(String address) throws Exception {
        URL url = new URL(address);
        for (int hop = 0; hop < 6; hop++) {
            String host = url.getHost();
            boolean allowFixture = DeltosUpdateConfig.FIXTURE && hop == 0 && "http".equals(url.getProtocol())
                    && "10.0.2.2".equals(host) && url.getPort() == 8765;
            boolean allowRelease = "https".equals(url.getProtocol()) && url.getPort() == -1
                    && (host.equals("github.com") || host.equals("release-assets.githubusercontent.com")
                        || host.equals("objects.githubusercontent.com") || url.toString().equals(FEED));
            if (url.getUserInfo() != null || !(allowFixture || (!DeltosUpdateConfig.FIXTURE && allowRelease)))
                throw new SecurityException("origin");
            HttpURLConnection h = (HttpURLConnection) url.openConnection();
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(10_000);
            h.setReadTimeout(20_000);
            h.setRequestProperty("Accept", "application/octet-stream");
            int code = h.getResponseCode();
            if (code == 200) return h;
            String location = h.getHeaderField("Location");
            h.disconnect();
            if (code < 300 || code >= 400 || location == null) throw new java.io.IOException("release unavailable");
            url = new URL(url, location);
        }
        throw new java.io.IOException("redirect limit");
    }

    private static byte[] readManifest() throws Exception {
        HttpURLConnection h = connection(FEED);
        try (InputStream in = h.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) != -1;) {
                if (out.size() + n > 16_384) throw new SecurityException("manifest length");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally { h.disconnect(); }
    }

    private static String signer(PackageInfo info) throws Exception {
        if (info.signingInfo == null) return "";
        Signature[] signers = info.signingInfo.getApkContentsSigners();
        return signers != null && signers.length == 1
            ? hex(MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray())) : "";
    }
    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder();
        for (byte b : bytes) out.append(String.format(Locale.ROOT, "%02x", b & 255));
        return out.toString();
    }

    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return null; }
    @Override public String getType(Uri u) { return null; }
    @Override public Uri insert(Uri u, ContentValues v) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
