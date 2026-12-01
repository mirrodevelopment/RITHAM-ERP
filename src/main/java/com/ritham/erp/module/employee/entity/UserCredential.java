package com.ritham.erp.module.employee.entity;

import jakarta.persistence.*;
import lombok.*;

import java.time.LocalDateTime;

/**
 * Dedicated credential vault & Quick Login metadata stored per employee in {@code user_credentials}.
 */
@Entity
@Table(name = "user_credentials")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UserCredential {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id", nullable = false, unique = true)
    private Employee employee;

    @Column(nullable = false, length = 50)
    private String username;

    @Column(name = "display_label", length = 100)
    private String displayLabel;

    @Column(name = "role_tone", length = 30)
    private String roleTone;

    @Builder.Default
    @Column(name = "is_quick_login", nullable = false)
    private Boolean isQuickLogin = false;

    @Builder.Default
    @Column(name = "quick_login_order", nullable = false)
    private Integer quickLoginOrder = 100;

    @Column(name = "encrypted_password", length = 512)
    private String encryptedPassword;

    @Column(name = "encrypted_old_password", length = 512)
    private String encryptedOldPassword;

    @Column(name = "password_updated_at")
    private LocalDateTime passwordUpdatedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", nullable = false)
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        LocalDateTime now = LocalDateTime.now();
        if (createdAt == null) createdAt = now;
        if (updatedAt == null) updatedAt = now;
        if (isQuickLogin == null) isQuickLogin = false;
        if (quickLoginOrder == null) quickLoginOrder = 100;
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
