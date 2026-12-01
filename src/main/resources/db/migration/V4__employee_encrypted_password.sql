-- V4: Encrypted Current Password Vault (decryption restricted strictly to System Administrator)
ALTER TABLE employees ADD COLUMN IF NOT EXISTS encrypted_password VARCHAR(512);
