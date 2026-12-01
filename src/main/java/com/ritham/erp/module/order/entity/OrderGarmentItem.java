package com.ritham.erp.module.order.entity;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "order_garment_items")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class OrderGarmentItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "order_id", nullable = false, updatable = false)
    private Long orderId;

    @Column(name = "garment_type", nullable = false, length = 100)
    private String garmentType;

    @Column(name = "quantity", nullable = false)
    private Integer quantity;

    @Column(name = "unit_prices_json", nullable = false, columnDefinition = "TEXT")
    private String unitPricesJson;

    @Column(name = "delivered_units_json", nullable = false, columnDefinition = "TEXT")
    private String deliveredUnitsJson;

    @Column(name = "subtotal_amount", nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotalAmount;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        if (createdAt == null) {
            createdAt = LocalDateTime.now();
        }
        if (quantity == null || quantity < 1) {
            quantity = 1;
        }
        if (unitPricesJson == null || unitPricesJson.isBlank()) {
            unitPricesJson = "[]";
        }
        if (deliveredUnitsJson == null || deliveredUnitsJson.isBlank()) {
            deliveredUnitsJson = "[]";
        }
        if (subtotalAmount == null) {
            subtotalAmount = BigDecimal.ZERO;
        }
    }
}
