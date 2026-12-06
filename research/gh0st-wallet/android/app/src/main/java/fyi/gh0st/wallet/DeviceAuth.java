package fyi.gh0st.wallet;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Intent;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import java.util.function.Consumer;

/** One system confirmation at a time. All entry points run on the activity's main thread. */
final class DeviceAuth {
    private final Activity activity;
    private final int credentialRequestCode;
    private Runnable approved;
    private Consumer<String> declined;
    private CancellationSignal biometricSignal;
    private boolean waitingForCredential;

    DeviceAuth(Activity activity, int credentialRequestCode) {
        this.activity = activity;
        this.credentialRequestCode = credentialRequestCode;
    }

    void start(String title, String description, boolean allowBiometrics,
               Runnable onApproved, Consumer<String> onDeclined) {
        if (approved != null) throw new IllegalStateException("Device confirmation is already open.");
        approved = onApproved;
        declined = onDeclined;
        KeyguardManager keyguard = activity.getSystemService(KeyguardManager.class);
        if (keyguard == null || !keyguard.isDeviceSecure()) {
            reject("Set a device PIN, pattern or password, then try again.");
            return;
        }
        if (allowBiometrics && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                if (hasStrongBiometric()) {
                    startBiometric(title, description, keyguard);
                    return;
                }
            } catch (RuntimeException unavailable) {
                // Some device implementations advertise a sensor that cannot open a prompt.
                clearBiometricPrompt();
            }
        }
        startCredential(title, description, keyguard);
    }

    @android.annotation.TargetApi(Build.VERSION_CODES.R)
    private boolean hasStrongBiometric() {
        BiometricManager manager = activity.getSystemService(BiometricManager.class);
        return manager != null && manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                == BiometricManager.BIOMETRIC_SUCCESS;
    }

    @android.annotation.TargetApi(Build.VERSION_CODES.R)
    private void startBiometric(String title, String description, KeyguardManager keyguard) {
        int methods = BiometricManager.Authenticators.BIOMETRIC_STRONG
                | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
        BiometricPrompt prompt = new BiometricPrompt.Builder(activity)
                .setTitle(title)
                .setDescription(description)
                .setAllowedAuthenticators(methods)
                .setConfirmationRequired(true)
                .build();
        CancellationSignal signal = new CancellationSignal();
        biometricSignal = signal;
        prompt.authenticate(signal, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                if (biometricSignal == signal) accept();
            }

            @Override public void onAuthenticationError(int error, CharSequence message) {
                if (biometricSignal != signal) return;
                biometricSignal = null;
                switch (error) {
                    case BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE:
                    case BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT:
                    case BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS:
                    case BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT:
                    case BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT:
                    case BiometricPrompt.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED:
                        startCredential(title, description, keyguard);
                        break;
                    case BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED:
                    case BiometricPrompt.BIOMETRIC_ERROR_CANCELED:
                        reject("Device confirmation canceled.");
                        break;
                    default:
                        reject(message == null || message.length() == 0
                                ? "Device confirmation failed. Try again." : message.toString());
                }
            }
            // An unrecognized finger or face is a non-terminal event. Android keeps the prompt open for retry.
        });
    }

    @SuppressWarnings("deprecation")
    private void startCredential(String title, String description, KeyguardManager keyguard) {
        try {
            Intent intent = keyguard.createConfirmDeviceCredentialIntent(title, description);
            if (intent != null) {
                waitingForCredential = true;
                activity.startActivityForResult(intent, credentialRequestCode);
                return;
            }
        } catch (RuntimeException unavailable) {
            // Return the wallet to its review screen so the user can retry confirmation.
        }
        reject("Device confirmation is unavailable. Check your screen lock and try again.");
    }

    boolean onCredentialResult(int resultCode) {
        if (!waitingForCredential) return false;
        if (resultCode == Activity.RESULT_OK) accept();
        else reject("Device confirmation canceled.");
        return true;
    }

    private void accept() {
        Runnable action = approved;
        reset();
        if (action != null) action.run();
    }

    private void reject(String reason) {
        Consumer<String> action = declined;
        reset();
        if (action != null) action.accept(reason);
    }

    private void reset() {
        approved = null;
        declined = null;
        waitingForCredential = false;
        biometricSignal = null;
    }

    private void clearBiometricPrompt() {
        CancellationSignal signal = biometricSignal;
        biometricSignal = null;
        if (signal != null) signal.cancel();
    }

    void cancel() {
        clearBiometricPrompt();
        reset();
    }
}
