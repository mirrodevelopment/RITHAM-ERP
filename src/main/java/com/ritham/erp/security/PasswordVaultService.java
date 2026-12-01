package com.ritham.erp.security;

import com.ritham.erp.common.config.AppProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.Base64;

/**
 * Symmetric AES-256-GCM vault for storing recoverable current/old passwords
 * alongside BCrypt {@code passwordHash}, restricted strictly to System Administrator reveals.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class PasswordVaultService {

    private static final String CIPHER_PREFIX = "v1:";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int IV_LENGTH_BYTES = 12;
    private static final int GCM_TAG_BITS = 128;

    private final AppProperties appProperties;
    private final SecureRandom secureRandom = new SecureRandom();

    public String encrypt(String plainPassword) {
        if (plainPassword == null || plainPassword.isBlank()) {
            return null;
        }
        try {
            byte[] iv = new byte[IV_LENGTH_BYTES];
            secureRandom.nextBytes(iv);

            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, deriveAesKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] cipherBytes = cipher.doFinal(plainPassword.getBytes(StandardCharsets.UTF_8));

            byte[] combined = new byte[iv.length + cipherBytes.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(cipherBytes, 0, combined, iv.length, cipherBytes.length);

            return CIPHER_PREFIX + Base64.getEncoder().encodeToString(combined);
        } catch (Exception ex) {
            log.warn("Failed to encrypt password for vault storage: {}", ex.getMessage());
            return null;
        }
    }

    public String decrypt(String encryptedValue) {
        if (encryptedValue == null || encryptedValue.isBlank() || !encryptedValue.startsWith(CIPHER_PREFIX)) {
            return null;
        }
        try {
            byte[] combined = Base64.getDecoder().decode(encryptedValue.substring(CIPHER_PREFIX.length()));
            if (combined.length <= IV_LENGTH_BYTES) {
                return null;
            }
            byte[] iv = Arrays.copyOfRange(combined, 0, IV_LENGTH_BYTES);
            byte[] cipherBytes = Arrays.copyOfRange(combined, IV_LENGTH_BYTES, combined.length);

            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, deriveAesKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] plainBytes = cipher.doFinal(cipherBytes);
            return new String(plainBytes, StandardCharsets.UTF_8);
        } catch (Exception ex) {
            log.warn("Failed to decrypt stored password from vault: {}", ex.getMessage());
            return null;
        }
    }

    private SecretKey deriveAesKey() throws Exception {
        String configuredSecret = (appProperties != null && appProperties.getJwt() != null)
                ? appProperties.getJwt().getSecret()
                : null;
        String keyMaterial = (configuredSecret != null && !configuredSecret.isBlank())
                ? configuredSecret
                : "RithamErpFallbackVaultSecretForTestContexts";
        MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
        byte[] keyBytes = sha256.digest(("RITHAM_CREDENTIAL_VAULT:" + keyMaterial).getBytes(StandardCharsets.UTF_8));
        return new SecretKeySpec(keyBytes, "AES");
    }
}
