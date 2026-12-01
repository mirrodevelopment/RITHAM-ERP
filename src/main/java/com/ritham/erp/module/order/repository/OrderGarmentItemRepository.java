package com.ritham.erp.module.order.repository;

import com.ritham.erp.module.order.entity.OrderGarmentItem;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface OrderGarmentItemRepository extends JpaRepository<OrderGarmentItem, Long> {

    List<OrderGarmentItem> findAllByOrderIdOrderByIdAsc(Long orderId);

    List<OrderGarmentItem> findAllByOrderIdInOrderByIdAsc(Collection<Long> orderIds);
}
